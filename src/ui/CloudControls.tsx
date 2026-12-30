import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { designProperties, track } from '../analytics';
import {
  clearClaimTicket,
  getCurrentUser,
  hasPendingAuthState,
  inspectAuthRedirectError,
  isCurrentSessionAnonymous,
  onAuthChange,
  readClaimTicket,
  refreshSession,
  saveClaimTicket,
  signInWithGoogle,
  signOut,
  type AuthUser,
} from '../backend/auth';
import {
  ApiError,
  claimAccount,
  createClaimTicket,
  deleteAccount,
  deleteDesign,
  getDesign,
  getPublicLibrary,
  getSharedDesign,
  listDesigns,
  listGeneratedArtworks,
  listKeptArtworks,
  renameDesign,
  saveDesign,
  shareDesign,
  shareUrl,
  unshareDesign,
  type DesignSummary,
} from '../backend/client';
import { downloadDesign } from '../export/download';
import { formatDate } from '../i18n/format';
import { documentProblemText } from '../i18n/text';
import { toDocument, type DesignDocument } from '../model/document';
import { forgetArtwork, keepArtwork as keepArtworkLocally } from '../shapes/custom';
import { artworkOf, customShapeId, registerArtwork, setLibraryShapes, unregisterArtwork } from '../shapes/registry';
import { EXAMPLES, type ExampleId } from '../state/examples';
import { isFresh } from '../state/fresh';
import { useStore } from '../state/store';
import { useTour } from '../state/tour';
import { AuthModal, type AuthModalMode } from './AuthModal';
import { DesignPreview } from './DesignPreview';
import { Dialog } from './Dialog';

function isDraftEdited(): boolean {
  const { spec, colours, batch } = useStore.getState();
  if (batch.enabled && batch.raw.trim().length > 0) return true;
  return !isFresh(spec, colours);
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/** Keeps "My shapes" in sync with backend AI shapes: only kept ones are listed and cached locally. */
async function syncAllAiArtworks(): Promise<void> {
  const [keptItems, historyItems] = await Promise.all([listKeptArtworks(), listGeneratedArtworks()]);
  const currentShapeId = useStore.getState().spec.shape.id;
  const pinned = currentShapeId.startsWith('art:') ? currentShapeId.slice(4) : null;
  const keptIds = new Set(keptItems.map((item) => item.id));

  for (const item of historyItems) {
    if (keptIds.has(item.id)) continue;
    const record = { id: item.id, svg: item.svg, name: item.name, size: item.size, holeAnchors: item.holeAnchors };
    forgetArtwork(item.id);
    registerArtwork(record, { listed: false });
  }
  for (const item of keptItems) {
    const record = { id: item.id, svg: item.svg, name: item.name, size: item.size, holeAnchors: item.holeAnchors };
    const shapeId = registerArtwork(record, { listed: true });
    const kept = artworkOf(shapeId) ?? record;
    for (const dropped of keepArtworkLocally(kept, pinned)) unregisterArtwork(customShapeId(dropped));
  }
}

/**
 * Connected-mode controls: Save, My designs (open, rename, delete, share,
 * download), opening `?d=<shareId>` links, and account sign-in / registration
 * pop-up + account menu. Loaded lazily only when `VITE_API_URL` is configured,
 * so static builds never include it or Supabase.
 */
export default function CloudControls() {
  const { t } = useTranslation();
  const accountLabel = (account: AuthUser) => account.name || account.email || t('account.fallbackName');
  const { loadDocument, setDesignId, setNotice } = useStore.getState();

  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);

  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  /** Set while asking whether to replace the saved copy; says if the shape differs from it. */
  const [saveConfirm, setSaveConfirm] = useState<{ shapeChanged: boolean } | null>(null);
  /** The shape the saved copy had when it was last saved or opened here, when known. */
  const savedShapeId = useRef<string | null>(null);
  /** Where the footer keeps Save design and My designs (see ExportBar). */
  const [footerSlot, setFooterSlot] = useState<HTMLElement | null>(null);
  /** A profile picture that failed to load; the plain icon is shown in its place. */
  const [brokenAvatar, setBrokenAvatar] = useState<string | null>(null);
  useEffect(() => setFooterSlot(document.getElementById('cloud-actions-slot')), []);
  useEffect(() => {
    if (!saveConfirm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSaveConfirm(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveConfirm]);

  const [dialogOpen, setDialogOpen] = useState(false);
  /** The tour is showing where saved designs are, with the gallery open. */
  const guided = useTour((s) => s.step === 'library');
  const [designs, setDesigns] = useState<DesignSummary[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [pendingShare, setPendingShare] = useState<DesignDocument | null>(null);
  const handledShare = useRef(false);
  const authSubscribed = useRef(false);
  const claiming = useRef<Promise<void> | null>(null);

  /** Consumes any stored anonymous claim ticket once a permanent account is signed in. */
  const finishPendingClaim = useCallback((): Promise<void> => {
    if (claiming.current) return claiming.current;
    const ticket = readClaimTicket();
    if (!ticket) return Promise.resolve();
    const run = (async () => {
      try {
        const { claimedDesigns } = await claimAccount(ticket);
        clearClaimTicket();
        if (claimedDesigns > 0) track('account_merged', { claimed_designs: claimedDesigns });
      } catch {
        // Clear expired or already-used tickets so we don't retry them on every reload.
        clearClaimTicket();
      } finally {
        claiming.current = null;
      }
    })();
    claiming.current = run;
    return run;
  }, []);

  const attachAuthListener = useCallback(() => {
    if (authSubscribed.current) return;
    authSubscribed.current = true;
    onAuthChange((event, nextUser) => {
      setUser(nextUser);
      if (event === 'PASSWORD_RECOVERY') {
        setAuthModalMode('reset');
        return;
      }
      if ((event === 'SIGNED_IN' || event === 'USER_UPDATED') && nextUser && !nextUser.anonymous) {
        void finishPendingClaim().then(() => syncAllAiArtworks().catch(() => {}));
      }
    });
  }, [finishPendingClaim]);

  // Initialize auth state on startup ONLY if a session already exists or we just returned from an auth redirect/email link.
  useEffect(() => {
    if (!hasPendingAuthState()) return;
    const outcome = inspectAuthRedirectError();
    attachAuthListener();

    void (async () => {
      if (outcome.kind === 'identity-already-exists') {
        // linkIdentity failed because this Google account already exists: keep anonymous work via claim ticket and sign in.
        try {
          if (await isCurrentSessionAnonymous()) {
            if (!readClaimTicket()) saveClaimTicket(await createClaimTicket());
          }
          await signInWithGoogle({ forceSignIn: true });
        } catch (err) {
          setNotice(errorMessage(err, t('errors.auth.googleFailed')));
        }
        return;
      }
      if (outcome.kind === 'cancelled') {
        setNotice(t('errors.auth.cancelled'));
        setUser(await getCurrentUser());
        return;
      }
      if (outcome.kind === 'error') {
        setNotice(outcome.message);
        setUser(await getCurrentUser());
        return;
      }

      // Check existing session; refresh once if returning from a linkIdentity OAuth callback so is_anonymous updates.
      const callbackParams = `${window.location.search}&${window.location.hash}`;
      const hadAuthParams = /(?:code=|access_token=|type=)/.test(callbackParams);
      const isRecovery = /type=recovery/.test(callbackParams);
      let current = await getCurrentUser();
      if (hadAuthParams && current) {
        current = await refreshSession();
        if (current && !current.anonymous) {
          if (!isRecovery && current.isNewGoogleRegistration) track('user_registered', { provider: 'google' });
          track('user_signed_in', { provider: current.provider ?? 'google' });
        }
      }
      setUser(current);
      if (current && !current.anonymous) {
        await finishPendingClaim();
        void syncAllAiArtworks().catch(() => {});
      }
    })();
  }, [attachAuthListener, finishPendingClaim, setNotice]);

  // Fetch published library shapes and sync any saved AI shapes once at startup in connected mode.
  useEffect(() => {
    void getPublicLibrary()
      .then((shapes) => setLibraryShapes(shapes))
      .catch(() => {
        // Offline / backend down: cached library shapes stay active in the picker.
      });
    void syncAllAiArtworks().catch(() => {
      // Offline / backend down: cached shapes stay active in the picker.
    });
  }, []);

  // Check for a `?d=<shareId>` link once on startup.
  useEffect(() => {
    if (handledShare.current) return;
    const url = new URL(window.location.href);
    const shareId = url.searchParams.get('d')?.trim();
    if (!shareId) return;
    handledShare.current = true;
    url.searchParams.delete('d');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);

    void (async () => {
      try {
        const doc = await getSharedDesign(shareId);
        if (isDraftEdited()) {
          setPendingShare(doc);
        } else {
          const opened = loadDocument(doc);
          if (!opened.ok) setNotice(documentProblemText(t, opened));
          track('share_link_visited', { result: opened.ok ? 'opened' : 'failed' });
        }
      } catch (err) {
        setNotice(errorMessage(err, t('share.notFound')));
        track('share_link_visited', { result: 'failed' });
      }
    })();
  }, [loadDocument, setNotice]);

  // Close dialogs and account menu with Escape or outside click.
  useEffect(() => {
    if (!dialogOpen && !pendingShare && !authModalMode && !deleteAccountOpen && !accountMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (deleteAccountOpen && !deletingAccount) setDeleteAccountOpen(false);
      else if (authModalMode) setAuthModalMode(null);
      else if (pendingShare) onDeclineShared();
      else if (dialogOpen) setDialogOpen(false);
      else if (accountMenuOpen) {
        setAccountMenuOpen(false);
        // Back to the button that opened the menu, so the keyboard carries on from there.
        accountButtonRef.current?.focus();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (accountMenuOpen && accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [dialogOpen, pendingShare, authModalMode, deleteAccountOpen, deletingAccount, accountMenuOpen]);

  /** A design that already has a saved copy asks first: saving would replace that copy. */
  const onSave = () => {
    if (saving) return;
    const { spec, designId } = useStore.getState();
    if (designId !== null) {
      setSaveConfirm({ shapeChanged: savedShapeId.current !== null && savedShapeId.current !== spec.shape.id });
      return;
    }
    void performSave(false);
  };

  const performSave = async (asNew: boolean) => {
    if (saving) return;
    setSaveConfirm(null);
    attachAuthListener();
    const { spec, colours, designId: currentId } = useStore.getState();
    const designId = asNew ? null : currentId;
    const doc = toDocument(spec, colours);
    const isNew = designId === null;
    const design = designProperties(spec, colours);
    setSaving(true);
    setSavedFlash(false);
    setNotice(null);
    try {
      const saved = await saveDesign(doc, designId);
      const now = useStore.getState();
      // Do not overwrite designId if the user started over or opened another design while saving.
      if (now.designId === currentId && (designId !== null || now.spec.shape.id === spec.shape.id)) {
        setDesignId(saved.id);
        savedShapeId.current = spec.shape.id;
      }
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
      track('design_saved', { ...design, is_new: isNew });
    } catch (err) {
      setNotice(errorMessage(err, t('errors.save')));
      track('design_save_failed', { reason: err instanceof ApiError ? err.code : 'network' });
    } finally {
      setSaving(false);
    }
  };

  const refreshList = async () => {
    setLoadingList(true);
    setListError(null);
    try {
      // If a sign-in merge is still running, wait for it so newly merged designs appear immediately.
      if (claiming.current) await claiming.current;
      setDesigns(await listDesigns());
    } catch (err) {
      setListError(errorMessage(err, t('errors.loadDesigns')));
    } finally {
      setLoadingList(false);
    }
  };

  const onOpenList = () => {
    setDialogOpen(true);
    track('my_designs_opened');
    setRenamingId(null);
    setDeletingId(null);
    setSharingId(null);
    setCopiedId(null);
    void refreshList();
  };

  useEffect(() => {
    if (guided) void refreshList();
  }, [guided]);

  const exampleDocument = (id: ExampleId): DesignDocument => ({
    ...EXAMPLES.find((example) => example.id === id)!.document,
    name: t('designs.examples.title', { name: t(`designs.examples.names.${id}`) }),
  });

  /** An example opens as a new design: saving it makes the visitor's own copy. */
  const onOpenExample = (id: ExampleId) => {
    const opened = loadDocument(exampleDocument(id));
    if (!opened.ok) {
      setListError(documentProblemText(t, opened));
      return;
    }
    savedShapeId.current = null;
    setDialogOpen(false);
    track('design_opened', { shape_id: opened.document.spec.shape.id, has_artwork: opened.document.artwork !== undefined, is_example: true });
  };

  const onDownloadExample = (id: ExampleId) => {
    const design = exampleDocument(id);
    const artwork = design.artwork ?? artworkOf(design.spec.shape.id);
    downloadDesign({ ...design, ...(artwork ? { artwork } : {}) });
    track('saved_design_downloaded', { shape_id: design.spec.shape.id, has_artwork: artwork !== undefined, is_example: true });
  };

  const onOpenDesign = async (id: string) => {
    setBusyId(id);
    setListError(null);
    try {
      const saved = await getDesign(id);
      const opened = loadDocument(saved.document, { designId: saved.id });
      if (!opened.ok) {
        setListError(documentProblemText(t, opened));
        return;
      }
      if (saved.artworkRemoved) {
        setNotice(t('designs.artworkRemoved'));
      }
      savedShapeId.current = opened.document.spec.shape.id;
      setDialogOpen(false);
      track('design_opened', { shape_id: opened.document.spec.shape.id, has_artwork: opened.document.artwork !== undefined, is_example: false });
    } catch (err) {
      setListError(errorMessage(err, t('errors.openDesign')));
    } finally {
      setBusyId(null);
    }
  };

  const onRenameSubmit = async (id: string) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    setBusyId(id);
    setListError(null);
    try {
      const updated = await renameDesign(id, trimmed);
      setDesigns((prev) => prev.map((d) => (d.id === id ? { ...d, name: updated.name, updatedAt: updated.updatedAt } : d)));
      setRenamingId(null);
      track('design_renamed');
    } catch (err) {
      setListError(errorMessage(err, t('errors.rename')));
    } finally {
      setBusyId(null);
    }
  };

  const onDeleteConfirm = async (id: string) => {
    setBusyId(id);
    setListError(null);
    try {
      await deleteDesign(id);
      setDesigns((prev) => prev.filter((d) => d.id !== id));
      setDeletingId(null);
      if (sharingId === id) setSharingId(null);
      if (useStore.getState().designId === id) setDesignId(null);
      track('design_deleted');
    } catch (err) {
      setListError(errorMessage(err, t('errors.deleteDesign')));
    } finally {
      setBusyId(null);
    }
  };

  const onDownloadDesign = async (id: string) => {
    setBusyId(id);
    setListError(null);
    try {
      const saved = await getDesign(id);
      downloadDesign(saved.document);
      track('saved_design_downloaded', { shape_id: saved.document.spec.shape.id, has_artwork: saved.document.artwork !== undefined, is_example: false });
    } catch (err) {
      setListError(errorMessage(err, t('errors.downloadDesign')));
    } finally {
      setBusyId(null);
    }
  };

  const onCreateShare = async (id: string) => {
    setBusyId(id);
    setListError(null);
    try {
      const shareId = await shareDesign(id);
      setDesigns((prev) => prev.map((d) => (d.id === id ? { ...d, shareId } : d)));
      track('share_link_created');
    } catch (err) {
      setListError(errorMessage(err, t('errors.share')));
    } finally {
      setBusyId(null);
    }
  };

  const onStopSharing = async (id: string) => {
    setBusyId(id);
    setListError(null);
    try {
      await unshareDesign(id);
      setDesigns((prev) => prev.map((d) => (d.id === id ? { ...d, shareId: null } : d)));
      setSharingId(null);
      setCopiedId(null);
      track('share_link_removed');
    } catch (err) {
      setListError(errorMessage(err, t('errors.unshare')));
    } finally {
      setBusyId(null);
    }
  };

  const onCopyLink = async (id: string, shareId: string) => {
    const link = shareUrl(shareId);
    try {
      await navigator.clipboard.writeText(link);
      track('share_link_copied');
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
    } catch {
      setListError(t('share.copyManually'));
    }
  };

  const onAcceptShared = () => {
    if (!pendingShare) return;
    const opened = loadDocument(pendingShare);
    if (!opened.ok) setNotice(documentProblemText(t, opened));
    setPendingShare(null);
    track('share_link_visited', { result: opened.ok ? 'opened' : 'failed' });
  };

  const onDeclineShared = () => {
    setPendingShare(null);
    track('share_link_visited', { result: 'declined' });
  };

  const onSignedIn = async (signedInUser: AuthUser, provider: 'google' | 'email') => {
    setUser(signedInUser);
    await finishPendingClaim();
    track('user_signed_in', { provider });
  };

  const onSignOut = async () => {
    setAccountMenuOpen(false);
    setDialogOpen(false);
    setDesignId(null);
    setDesigns([]);
    await signOut();
    setUser(null);
    track('user_signed_out');
  };

  const onDeleteAccountConfirm = async () => {
    setDeletingAccount(true);
    setNotice(null);
    try {
      await deleteAccount();
      await signOut();
      setUser(null);
      setDesigns([]);
      setDesignId(null);
      setDeleteAccountOpen(false);
      setAccountMenuOpen(false);
      setDialogOpen(false);
      track('account_deleted');
    } catch (err) {
      setNotice(errorMessage(err, t('errors.deleteAccount')));
    } finally {
      setDeletingAccount(false);
    }
  };

  const isSignedIn = user !== null && !user.anonymous;

  return (
    <>
      {/* Save design and My designs live in the footer, beside the file buttons. */}
      {footerSlot &&
        createPortal(
          <>
            <button type="button" className="ghost" data-tour="saving" disabled={saving} onClick={onSave} aria-label={t('designs.save')} title={t('designs.save')}>
              <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4.5 12.5h7.2a2.8 2.8 0 0 0 .4-5.57A4 4 0 0 0 4.3 5.6 2.7 2.7 0 0 0 4.5 12.5Z" />
              </svg>
              <span className="ghost-label">{saving ? t('designs.saving') : savedFlash ? t('designs.saved') : t('designs.save')}</span>
            </button>
            <button type="button" className="ghost" data-tour="saving" onClick={onOpenList} aria-label={t('designs.mine')} title={t('designs.mine')}>
              <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M2.5 3.5h11M2.5 8h11M2.5 12.5h7.5" />
              </svg>
              <span className="ghost-label">{t('designs.mine')}</span>
            </button>
          </>,
          footerSlot,
        )}

      {saveConfirm && (
        <Dialog labelledBy="save-confirm-title" className="modal-compact" onDismiss={() => setSaveConfirm(null)}>
          <div className="modal-header">
            <h2 id="save-confirm-title">{t('designs.replaceTitle')}</h2>
          </div>
          <div className="modal-body">
            <p>{saveConfirm.shapeChanged ? t('designs.replaceShapeChanged') : t('designs.replaceSame')}</p>
            <div className="modal-footer">
              <button type="button" className="ghost" onClick={() => setSaveConfirm(null)}>
                {t('common.cancel')}
              </button>
              <button type="button" className="ghost" onClick={() => void performSave(true)}>
                {t('designs.saveAsNew')}
              </button>
              <button type="button" className="primary" onClick={() => void performSave(false)}>
                {t('designs.replace')}
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {isSignedIn ? (
        <div className="account-menu-wrap" ref={accountMenuRef}>
          <button
            ref={accountButtonRef}
            type="button"
            className="ghost account-btn"
            aria-haspopup="menu"
            aria-expanded={accountMenuOpen}
            onClick={() => setAccountMenuOpen((open) => !open)}
            title={user.email ?? accountLabel(user)}
          >
            {user.avatarUrl && brokenAvatar !== user.avatarUrl ? (
              <img
                className="account-avatar"
                src={user.avatarUrl}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setBrokenAvatar(user.avatarUrl)}
              />
            ) : (
              <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="5.5" r="2.5" />
                <path d="M3 13.5c.6-2.5 2.5-3.8 5-3.8s4.4 1.3 5 3.8" />
              </svg>
            )}
            <span className="ghost-label account-name">{accountLabel(user)}</span>
          </button>
          {accountMenuOpen && (
            <div className="account-menu" role="menu" aria-label={t('account.menuLabel')}>
              <div className="account-menu-header">
                <span className="account-menu-name">{accountLabel(user)}</span>
                {user.name && user.email && <span className="hint">{user.email}</span>}
              </div>
              <p className="hint account-privacy">{t('auth.deleteAnytime')}</p>
              <button type="button" role="menuitem" className="ghost" onClick={() => void onSignOut()}>
                {t('account.signOut')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="ghost danger"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setDeleteAccountOpen(true);
                }}
              >
                {t('account.delete')}
              </button>
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          className="ghost signin-btn"
          onClick={() => {
            attachAuthListener();
            setAuthModalMode('signin');
            track('sign_in_opened');
          }}
          aria-label={t('auth.titles.signin')}
          title={t('auth.titles.signin')}
        >
          <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="5.5" r="2.5" />
            <path d="M3 13.5c.6-2.5 2.5-3.8 5-3.8s4.4 1.3 5 3.8" />
          </svg>
          <span className="ghost-label">{t('auth.titles.signin')}</span>
        </button>
      )}

      {authModalMode && (
        <AuthModal
          mode={authModalMode}
          onModeChange={setAuthModalMode}
          onClose={() => setAuthModalMode(null)}
          onSignedIn={onSignedIn}
          onPasswordUpdated={() => setNotice(t('auth.passwordUpdated'))}
        />
      )}

      {deleteAccountOpen && (
        <Dialog labelledBy="delete-account-title" className="modal-compact" onDismiss={deletingAccount ? undefined : () => setDeleteAccountOpen(false)}>
          <div className="modal-header">
            <h2 id="delete-account-title">{t('account.deleteTitle')}</h2>
          </div>
          <div className="modal-body">
            <p>{t('account.deleteBody')}</p>
            <div className="modal-footer">
              <button type="button" className="ghost" disabled={deletingAccount} onClick={() => setDeleteAccountOpen(false)}>
                {t('common.cancel')}
              </button>
              <button type="button" className="ghost danger" disabled={deletingAccount} onClick={() => void onDeleteAccountConfirm()}>
                {deletingAccount ? t('account.deleting') : t('account.delete')}
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {(dialogOpen || guided) && (
        <Dialog labelledBy="my-designs-title" tour={guided ? 'library' : undefined} onDismiss={() => setDialogOpen(false)}>
          <div className="modal-header">
            <h2 id="my-designs-title">{t('designs.mine')}</h2>
            <button type="button" className="ghost" onClick={() => setDialogOpen(false)}>
              {t('common.close')}
            </button>
          </div>
          <div className="modal-body">
            {listError && (
              <div className="modal-error" role="alert">
                <span>{listError}</span>
                <button type="button" className="ghost" onClick={() => void refreshList()}>
                  {t('designs.retry')}
                </button>
              </div>
            )}
            {loadingList ? (
              <p className="hint" role="status">
                {t('designs.loading')}
              </p>
            ) : (
              designs.length === 0 && <p className="hint">{t('designs.empty')}</p>
            )}
            <ul className="design-list">
              {designs.map((d) => {
                const busy = busyId === d.id;
                const isRenaming = renamingId === d.id;
                const isDeleting = deletingId === d.id;
                const isSharing = sharingId === d.id;
                return (
                  <li key={d.id} className="design-item">
                    <div className="design-row">
                      <button
                        type="button"
                        className="design-thumb-btn"
                        disabled={busy}
                        title={t('designs.openNamed', { name: d.name })}
                        aria-label={t('designs.openNamed', { name: d.name })}
                        onClick={() => void onOpenDesign(d.id)}
                      >
                        <DesignPreview design={d} />
                      </button>
                      <div className="design-meta">
                        {isRenaming ? (
                          <form
                            className="design-rename-form"
                            onSubmit={(e) => {
                              e.preventDefault();
                              void onRenameSubmit(d.id);
                            }}
                          >
                            <input
                              type="text"
                              value={renameDraft}
                              maxLength={80}
                              aria-label={t('designs.nameLabel')}
                              autoFocus
                              onChange={(e) => setRenameDraft(e.target.value)}
                            />
                            <button type="submit" className="ghost" disabled={busy || !renameDraft.trim()}>
                              {t('designs.saveName')}
                            </button>
                            <button type="button" className="ghost" onClick={() => setRenamingId(null)}>
                              {t('common.cancel')}
                            </button>
                          </form>
                        ) : (
                          <>
                            <div className="design-title-row">
                              <span className="design-name">{d.name}</span>
                              {d.shareId && <span className="design-badge">{t('designs.shared')}</span>}
                            </div>
                            <span className="hint">{formatDate(d.updatedAt, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                          </>
                        )}
                      </div>
                      {!isRenaming && (
                        <div className="design-actions">
                          <button type="button" className="ghost" disabled={busy} onClick={() => void onOpenDesign(d.id)}>
                            {t('designs.open')}
                          </button>
                          <button
                            type="button"
                            className="ghost"
                            disabled={busy}
                            onClick={() => {
                              setRenamingId(d.id);
                              setRenameDraft(d.name);
                              setDeletingId(null);
                              setSharingId(null);
                            }}
                          >
                            {t('designs.rename')}
                          </button>
                          <button
                            type="button"
                            className="ghost"
                            disabled={busy}
                            onClick={() => {
                              setSharingId(isSharing ? null : d.id);
                              setDeletingId(null);
                              setRenamingId(null);
                            }}
                          >
                            {d.shareId ? t('share.link') : t('share.share')}
                          </button>
                          <button type="button" className="ghost" disabled={busy} onClick={() => void onDownloadDesign(d.id)}>
                            {t('designs.download')}
                          </button>
                          <button
                            type="button"
                            className="ghost danger"
                            disabled={busy}
                            onClick={() => {
                              setDeletingId(isDeleting ? null : d.id);
                              setSharingId(null);
                              setRenamingId(null);
                            }}
                          >
                            {t('designs.delete')}
                          </button>
                        </div>
                      )}
                    </div>

                    {isDeleting && (
                      <div className="design-subpanel" role="region" aria-label={t('designs.confirmDeleteLabel')}>
                        <p className="hint warning">{t('designs.confirmDelete', { name: d.name })}</p>
                        <div className="design-actions">
                          <button type="button" className="ghost danger" disabled={busy} onClick={() => void onDeleteConfirm(d.id)}>
                            {t('designs.confirmDeleteLabel')}
                          </button>
                          <button type="button" className="ghost" disabled={busy} onClick={() => setDeletingId(null)}>
                            {t('common.cancel')}
                          </button>
                        </div>
                      </div>
                    )}

                    {isSharing && (
                      <div className="design-subpanel" role="region" aria-label={t('share.label')}>
                        <p className="hint">{t('share.warning')}</p>
                        {d.shareId ? (
                          <div className="design-share-row">
                            <input
                              type="text"
                              readOnly
                              value={shareUrl(d.shareId)}
                              aria-label={t('share.link')}
                              onFocus={(e) => e.currentTarget.select()}
                            />
                            <button type="button" className="ghost" onClick={() => void onCopyLink(d.id, d.shareId!)}>
                              {copiedId === d.id ? t('share.copied') : t('share.copy')}
                            </button>
                            <button type="button" className="ghost danger" disabled={busy} onClick={() => void onStopSharing(d.id)}>
                              {t('share.stop')}
                            </button>
                          </div>
                        ) : (
                          <div className="design-actions">
                            <button type="button" className="ghost" disabled={busy} onClick={() => void onCreateShare(d.id)}>
                              {t('share.create')}
                            </button>
                            <button type="button" className="ghost" disabled={busy} onClick={() => setSharingId(null)}>
                              {t('common.cancel')}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
              {EXAMPLES.map(({ id }) => {
                const { name = '', spec, colours, artwork } = exampleDocument(id);
                const open = t('designs.openNamed', { name });
                return (
                  <li key={id} className="design-item">
                    <div className="design-row">
                      <button type="button" className="design-thumb-btn" title={open} aria-label={open} onClick={() => onOpenExample(id)}>
                        <DesignPreview design={{ id: `example-${id}`, name, shapeId: spec.shape.id, shareId: null, createdAt: '', updatedAt: '', spec, colours, artwork }} />
                      </button>
                      <div className="design-meta">
                        <span className="design-name">{name}</span>
                      </div>
                      <div className="design-actions">
                        <button type="button" className="ghost" onClick={() => onOpenExample(id)}>
                          {t('designs.open')}
                        </button>
                        <button type="button" className="ghost" onClick={() => onDownloadExample(id)}>
                          {t('designs.download')}
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </Dialog>
      )}

      {pendingShare && (
        <Dialog labelledBy="share-confirm-title" className="modal-compact">
          <div className="modal-header">
            <h2 id="share-confirm-title">{t('share.openTitle')}</h2>
          </div>
          <div className="modal-body">
            <p>
              {pendingShare.name || pendingShare.spec.text.content
                ? t('share.openBody', { name: pendingShare.name || pendingShare.spec.text.content })
                : t('share.openBodyUnnamed')}
            </p>
            <div className="modal-footer">
              <button type="button" className="ghost" onClick={onDeclineShared}>
                {t('share.keepDraft')}
              </button>
              <button type="button" className="primary" onClick={onAcceptShared}>
                {t('share.replaceDraft')}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
