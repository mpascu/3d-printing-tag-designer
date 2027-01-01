import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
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
import { claimAccount, createClaimTicket, deleteAccount, getPublicLibrary, getSharedDesign } from '../backend/client';
import { setLibraryShapes } from '../shapes/registry';
import { askToSignIn, isSignedIn as signedIn, takeTrip, useAccount } from '../state/account';
import { syncDrawings } from '../state/drawings';
import { loadLikes } from '../state/likes';
import { openInWorkshop } from '../state/opening';
import { goTo } from '../state/route';
import { useStore } from '../state/store';
import { loadUsername } from '../state/username';
import { AuthModal } from './AuthModal';
import { Dialog } from './Dialog';

const UsernameDialog = lazy(() => import('./UsernameDialog'));

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

const setUser = (user: AuthUser | null) => useAccount.setState({ user });
/** Whoever shows what is stored for the user asks for it again. */
const storedWorkChanged = () => useAccount.setState((s) => ({ revision: s.revision + 1 }));

/** Back from the sign-in service: to the page the visitor left, and on with what they were doing. */
function resumeTrip(): void {
  const trip = takeTrip();
  if (!trip) return;
  goTo(trip.page, { replace: true });
  if (trip.then === 'publish') useAccount.setState({ publishing: true });
}

/**
 * Connected-mode account controls, on every page: signing in, the account
 * menu, and what has to happen once when the site opens (finishing a sign-in,
 * the shape library, a shared design). Loaded lazily only when `VITE_API_URL`
 * is configured, so static builds never include it or Supabase.
 */
export default function AccountControls() {
  const { t } = useTranslation();
  const accountLabel = (account: AuthUser) => username || account.name || account.email || t('account.fallbackName');
  const { setDesignId, setNotice } = useStore.getState();

  const user = useAccount((s) => s.user);
  const isSignedIn = useAccount(signedIn);
  const username = useAccount((s) => s.username);
  const askForName = useAccount((s) => s.naming && s.username === null && !s.publishing && s.modal === null);
  const modal = useAccount((s) => s.modal);
  const then = useAccount((s) => s.then);
  const revision = useAccount((s) => s.revision);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  /** A profile picture that failed to load; the plain icon is shown in its place. */
  const [brokenAvatar, setBrokenAvatar] = useState<string | null>(null);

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
        storedWorkChanged();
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
        useAccount.setState({ modal: 'reset', then: null });
        return;
      }
      if ((event === 'SIGNED_IN' || event === 'USER_UPDATED') && nextUser && !nextUser.anonymous) {
        void finishPendingClaim().then(() => syncDrawings().catch(() => {}));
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
        void syncDrawings().catch(() => {});
        if (hadAuthParams && !isRecovery) {
          resumeTrip();
          useAccount.setState({ naming: true });
        }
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
    void syncDrawings().catch(() => {
      // Offline / backend down: cached shapes stay active in the picker.
    });
  }, []);

  // The hearts follow whoever is signed in, and a sign-in that brings likes along.
  const userId = user?.id;
  useEffect(() => void loadLikes(), [userId, revision]);

  // The username belongs to the account, so it is asked for again whenever another one is signed in.
  const accountId = isSignedIn ? userId : undefined;
  useEffect(() => {
    useAccount.setState({ username: undefined });
    // Unknown is fine for now: publishing asks again.
    if (accountId) loadUsername().catch(() => {});
  }, [accountId]);

  // Check for a `?d=<shareId>` link once on startup.
  useEffect(() => {
    if (handledShare.current) return;
    const url = new URL(window.location.href);
    const shareId = url.searchParams.get('d')?.trim();
    if (!shareId) return;
    handledShare.current = true;
    url.searchParams.delete('d');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);

    getSharedDesign(shareId).then(
      (document) => openInWorkshop({ kind: 'design', document, from: 'shared', onAnswer: (result) => track('share_link_visited', { result }) }),
      (err: unknown) => {
        setNotice(errorMessage(err, t('share.notFound')));
        track('share_link_visited', { result: 'failed' });
      },
    );
  }, [setNotice]);

  // Close dialogs and account menu with Escape or outside click.
  useEffect(() => {
    if (!modal && !deleteAccountOpen && !accountMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (deleteAccountOpen && !deletingAccount) setDeleteAccountOpen(false);
      else if (modal) useAccount.setState({ modal: null, then: null });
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
  }, [modal, deleteAccountOpen, deletingAccount, accountMenuOpen]);

  // The sign-in pop-up can be asked for from any page, before anything here has needed the sign-in service.
  useEffect(() => {
    if (modal) attachAuthListener();
  }, [modal, attachAuthListener]);

  const onSignedIn = async (signedInUser: AuthUser, provider: 'google' | 'email') => {
    setUser(signedInUser);
    await finishPendingClaim();
    track('user_signed_in', { provider });
    useAccount.setState({ naming: true, ...(then === 'publish' ? { publishing: true } : {}) });
  };

  const onSignOut = async () => {
    setAccountMenuOpen(false);
    setDesignId(null);
    await signOut();
    setUser(null);
    storedWorkChanged();
    track('user_signed_out');
  };

  const onDeleteAccountConfirm = async () => {
    setDeletingAccount(true);
    setNotice(null);
    try {
      await deleteAccount();
      await signOut();
      setUser(null);
      setDesignId(null);
      storedWorkChanged();
      setDeleteAccountOpen(false);
      setAccountMenuOpen(false);
      track('account_deleted');
    } catch (err) {
      setNotice(errorMessage(err, t('errors.deleteAccount')));
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <>
      {isSignedIn && user ? (
        <div className="account-menu-wrap ph-no-capture" ref={accountMenuRef}>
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
                {(username || user.name) && user.email && <span className="hint">{user.email}</span>}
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
            askToSignIn();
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

      {modal && (
        <AuthModal
          mode={modal}
          then={then}
          onModeChange={(mode) => useAccount.setState({ modal: mode })}
          onClose={() => useAccount.setState({ modal: null, then: null })}
          onSignedIn={onSignedIn}
          onPasswordUpdated={() => setNotice(t('auth.passwordUpdated'))}
        />
      )}

      {askForName && isSignedIn && (
        <Suspense fallback={null}>
          <UsernameDialog />
        </Suspense>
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
    </>
  );
}
