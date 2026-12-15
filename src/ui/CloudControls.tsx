import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import posthog from 'posthog-js';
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
import { toDocument, type DesignDocument } from '../model/document';
import { defaultSpec } from '../model/spec';
import { forgetArtwork, keepArtwork as keepArtworkLocally } from '../shapes/custom';
import { artworkOf, customShapeId, registerArtwork, setLibraryShapes, unregisterArtwork } from '../shapes/registry';
import { useStore } from '../state/store';
import { AuthModal, type AuthModalMode } from './AuthModal';
import { DesignPreview } from './DesignPreview';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function isDraftEdited(): boolean {
  const { spec, colours, batch } = useStore.getState();
  if (colours.plate !== null || colours.text !== null) return true;
  if (batch.enabled && batch.raw.trim().length > 0) return true;
  return JSON.stringify(spec) !== JSON.stringify(defaultSpec());
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function accountLabel(user: AuthUser): string {
  return user.name || user.email || 'Account';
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
  const posthogEnabled = Boolean(import.meta.env.VITE_POSTHOG_KEY && import.meta.env.VITE_POSTHOG_HOST);
  const { loadDocument, setDesignId, setNotice } = useStore.getState();

  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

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
        if (claimedDesigns > 0 && posthogEnabled) {
          posthog.capture('account_merged', { claimed_designs: claimedDesigns });
        }
      } catch {
        // Clear expired or already-used tickets so we don't retry them on every reload.
        clearClaimTicket();
      } finally {
        claiming.current = null;
      }
    })();
    claiming.current = run;
    return run;
  }, [posthogEnabled]);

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
          setNotice(errorMessage(err, 'Could not complete Google sign-in. Please try again.'));
        }
        return;
      }
      if (outcome.kind === 'cancelled') {
        setNotice('Sign-in was cancelled.');
        setUser(await getCurrentUser());
        return;
      }
      if (outcome.kind === 'error') {
        setNotice(outcome.message);
        setUser(await getCurrentUser());
        return;
      }

      // Check existing session; refresh once if returning from a linkIdentity OAuth callback so is_anonymous updates.
      const hadAuthParams = /(?:code=|access_token=|type=)/.test(`${window.location.search}&${window.location.hash}`);
      let current = await getCurrentUser();
      if (hadAuthParams && current) {
        current = await refreshSession();
        if (current && !current.anonymous && posthogEnabled) {
          posthog.capture('user_signed_in', { provider: current.provider ?? 'google' });
        }
      }
      setUser(current);
      if (current && !current.anonymous) {
        await finishPendingClaim();
        void syncAllAiArtworks().catch(() => {});
      }
    })();
  }, [attachAuthListener, finishPendingClaim, posthogEnabled, setNotice]);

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
          if (!opened.ok) setNotice(opened.message);
        }
      } catch (err) {
        setNotice(errorMessage(err, 'This shared design could not be found.'));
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
      else if (pendingShare) setPendingShare(null);
      else if (dialogOpen) setDialogOpen(false);
      else if (accountMenuOpen) setAccountMenuOpen(false);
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
      if (posthogEnabled) {
        posthog.capture('design_saved', { is_new: isNew, shape_id: spec.shape.id, has_artwork: doc.artwork !== undefined });
      }
    } catch (err) {
      setNotice(errorMessage(err, 'The design could not be saved. Please try again.'));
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
      setListError(errorMessage(err, 'Could not load your saved designs. Please try again.'));
    } finally {
      setLoadingList(false);
    }
  };

  const onOpenList = () => {
    setDialogOpen(true);
    setRenamingId(null);
    setDeletingId(null);
    setSharingId(null);
    setCopiedId(null);
    void refreshList();
  };

  const onOpenDesign = async (id: string) => {
    setBusyId(id);
    setListError(null);
    try {
      const saved = await getDesign(id);
      const opened = loadDocument(saved.document, { designId: saved.id });
      if (!opened.ok) {
        setListError(opened.message);
        return;
      }
      if (saved.artworkRemoved) {
        setNotice('The shape this design used was removed, so it is shown with the default shape.');
      }
      savedShapeId.current = opened.document.spec.shape.id;
      setDialogOpen(false);
      if (posthogEnabled) {
        posthog.capture('design_opened', { shape_id: opened.document.spec.shape.id, has_artwork: opened.document.artwork !== undefined });
      }
    } catch (err) {
      setListError(errorMessage(err, 'Could not open this design. Please try again.'));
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
    } catch (err) {
      setListError(errorMessage(err, 'Could not rename this design. Please try again.'));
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
      if (posthogEnabled) posthog.capture('design_deleted');
    } catch (err) {
      setListError(errorMessage(err, 'Could not delete this design. Please try again.'));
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
      if (posthogEnabled) {
        posthog.capture('saved_design_downloaded', {
          shape_id: saved.document.spec.shape.id,
          has_artwork: saved.document.artwork !== undefined,
        });
      }
    } catch (err) {
      setListError(errorMessage(err, 'Could not download this design. Please try again.'));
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
    } catch (err) {
      setListError(errorMessage(err, 'Could not create a share link. Please try again.'));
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
    } catch (err) {
      setListError(errorMessage(err, 'Could not stop sharing this design. Please try again.'));
    } finally {
      setBusyId(null);
    }
  };

  const onCopyLink = async (id: string, shareId: string) => {
    const link = shareUrl(shareId);
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 2000);
    } catch {
      setListError('Copy the link from the box below.');
    }
  };

  const onAcceptShared = () => {
    if (!pendingShare) return;
    const opened = loadDocument(pendingShare);
    if (!opened.ok) setNotice(opened.message);
    setPendingShare(null);
  };

  const onSignedIn = async (signedInUser: AuthUser, provider: 'google' | 'email') => {
    setUser(signedInUser);
    await finishPendingClaim();
    if (posthogEnabled) posthog.capture('user_signed_in', { provider });
  };

  const onSignOut = async () => {
    setAccountMenuOpen(false);
    setDialogOpen(false);
    setDesignId(null);
    setDesigns([]);
    await signOut();
    setUser(null);
    if (posthogEnabled) posthog.capture('user_signed_out');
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
      if (posthogEnabled) posthog.capture('account_deleted');
    } catch (err) {
      setNotice(errorMessage(err, 'Could not delete your account. Please try again.'));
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
            <button type="button" className="ghost" disabled={saving} onClick={onSave} aria-label="Save design" title="Save design">
              <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4.5 12.5h7.2a2.8 2.8 0 0 0 .4-5.57A4 4 0 0 0 4.3 5.6 2.7 2.7 0 0 0 4.5 12.5Z" />
              </svg>
              <span className="ghost-label">{saving ? 'Saving…' : savedFlash ? 'Saved' : 'Save design'}</span>
            </button>
            <button type="button" className="ghost" onClick={onOpenList} aria-label="My designs" title="My designs">
              <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M2.5 3.5h11M2.5 8h11M2.5 12.5h7.5" />
              </svg>
              <span className="ghost-label">My designs</span>
            </button>
          </>,
          footerSlot,
        )}

      {saveConfirm && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSaveConfirm(null);
          }}
        >
          <div className="modal modal-compact" role="dialog" aria-modal="true" aria-labelledby="save-confirm-title">
            <div className="modal-header">
              <h2 id="save-confirm-title">Replace the saved design?</h2>
            </div>
            <div className="modal-body">
              <p>
                {saveConfirm.shapeChanged
                  ? 'The shape has changed since this design was last saved. Saving replaces the saved copy with the new shape.'
                  : 'This design has been saved before. Saving replaces the saved copy with what you see now.'}
              </p>
              <div className="modal-footer">
                <button type="button" className="ghost" onClick={() => setSaveConfirm(null)}>
                  Cancel
                </button>
                <button type="button" className="ghost" onClick={() => void performSave(true)}>
                  Save as new design
                </button>
                <button type="button" className="primary" onClick={() => void performSave(false)}>
                  Replace saved design
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isSignedIn ? (
        <div className="account-menu-wrap" ref={accountMenuRef}>
          <button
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
            <div className="account-menu" role="menu" aria-label="Account">
              <div className="account-menu-header">
                <span className="account-menu-name">{accountLabel(user)}</span>
                {user.name && user.email && <span className="hint">{user.email}</span>}
              </div>
              <p className="hint account-privacy">You can delete your account and stored designs at any time</p>
              <button type="button" role="menuitem" className="ghost" onClick={() => void onSignOut()}>
                Sign out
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
                Delete account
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
          }}
          aria-label="Sign in"
          title="Sign in"
        >
          <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="5.5" r="2.5" />
            <path d="M3 13.5c.6-2.5 2.5-3.8 5-3.8s4.4 1.3 5 3.8" />
          </svg>
          <span className="ghost-label">Sign in</span>
        </button>
      )}

      {authModalMode && (
        <AuthModal
          mode={authModalMode}
          onModeChange={setAuthModalMode}
          onClose={() => setAuthModalMode(null)}
          onSignedIn={onSignedIn}
          onPasswordUpdated={() => setNotice('Your password has been updated.')}
        />
      )}

      {deleteAccountOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deletingAccount) setDeleteAccountOpen(false);
          }}
        >
          <div className="modal modal-compact" role="dialog" aria-modal="true" aria-labelledby="delete-account-title">
            <div className="modal-header">
              <h2 id="delete-account-title">Delete account?</h2>
            </div>
            <div className="modal-body">
              <p>This permanently deletes your account, all of your saved designs, custom artwork, and share links. This cannot be undone.</p>
              <div className="modal-footer">
                <button type="button" className="ghost" disabled={deletingAccount} onClick={() => setDeleteAccountOpen(false)}>
                  Cancel
                </button>
                <button type="button" className="ghost danger" disabled={deletingAccount} onClick={() => void onDeleteAccountConfirm()}>
                  {deletingAccount ? 'Deleting…' : 'Delete account'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {dialogOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDialogOpen(false);
          }}
        >
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="my-designs-title">
            <div className="modal-header">
              <h2 id="my-designs-title">My designs</h2>
              <button type="button" className="ghost" onClick={() => setDialogOpen(false)}>
                Close
              </button>
            </div>
            <div className="modal-body">
              {listError && (
                <div className="modal-error" role="alert">
                  <span>{listError}</span>
                  <button type="button" className="ghost" onClick={() => void refreshList()}>
                    Retry
                  </button>
                </div>
              )}
              {loadingList ? (
                <p className="hint" role="status">
                  Loading saved designs…
                </p>
              ) : designs.length === 0 ? (
                <p className="hint">No saved designs yet. Use Save in the top bar to keep your current design.</p>
              ) : (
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
                            title={`Open ${d.name}`}
                            aria-label={`Open ${d.name}`}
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
                                  aria-label="Design name"
                                  autoFocus
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                />
                                <button type="submit" className="ghost" disabled={busy || !renameDraft.trim()}>
                                  Save name
                                </button>
                                <button type="button" className="ghost" onClick={() => setRenamingId(null)}>
                                  Cancel
                                </button>
                              </form>
                            ) : (
                              <>
                                <div className="design-title-row">
                                  <span className="design-name">{d.name}</span>
                                  {d.shareId && <span className="design-badge">Shared</span>}
                                </div>
                                <span className="hint">{dateFormat.format(new Date(d.updatedAt))}</span>
                              </>
                            )}
                          </div>
                          {!isRenaming && (
                            <div className="design-actions">
                              <button type="button" className="ghost" disabled={busy} onClick={() => void onOpenDesign(d.id)}>
                                Open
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
                                Rename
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
                                {d.shareId ? 'Share link' : 'Share'}
                              </button>
                              <button type="button" className="ghost" disabled={busy} onClick={() => void onDownloadDesign(d.id)}>
                                Download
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
                                Delete
                              </button>
                            </div>
                          )}
                        </div>

                        {isDeleting && (
                          <div className="design-subpanel" role="region" aria-label="Confirm delete">
                            <p className="hint warning">Delete “{d.name}” permanently? This cannot be undone.</p>
                            <div className="design-actions">
                              <button type="button" className="ghost danger" disabled={busy} onClick={() => void onDeleteConfirm(d.id)}>
                                Confirm delete
                              </button>
                              <button type="button" className="ghost" disabled={busy} onClick={() => setDeletingId(null)}>
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}

                        {isSharing && (
                          <div className="design-subpanel" role="region" aria-label="Share design">
                            <p className="hint">Anyone with the link can see this design, including its text.</p>
                            {d.shareId ? (
                              <div className="design-share-row">
                                <input
                                  type="text"
                                  readOnly
                                  value={shareUrl(d.shareId)}
                                  aria-label="Share link"
                                  onFocus={(e) => e.currentTarget.select()}
                                />
                                <button type="button" className="ghost" onClick={() => void onCopyLink(d.id, d.shareId!)}>
                                  {copiedId === d.id ? 'Copied' : 'Copy link'}
                                </button>
                                <button type="button" className="ghost danger" disabled={busy} onClick={() => void onStopSharing(d.id)}>
                                  Stop sharing
                                </button>
                              </div>
                            ) : (
                              <div className="design-actions">
                                <button type="button" className="ghost" disabled={busy} onClick={() => void onCreateShare(d.id)}>
                                  Create share link
                                </button>
                                <button type="button" className="ghost" disabled={busy} onClick={() => setSharingId(null)}>
                                  Cancel
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {pendingShare && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal modal-compact" role="dialog" aria-modal="true" aria-labelledby="share-confirm-title">
            <div className="modal-header">
              <h2 id="share-confirm-title">Open shared design?</h2>
            </div>
            <div className="modal-body">
              <p>
                Opening “{pendingShare.name || pendingShare.spec.text.content || 'this shared design'}” will replace your current draft.
              </p>
              <div className="modal-footer">
                <button type="button" className="ghost" onClick={() => setPendingShare(null)}>
                  Keep my draft
                </button>
                <button type="button" className="primary" onClick={onAcceptShared}>
                  Replace draft
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
