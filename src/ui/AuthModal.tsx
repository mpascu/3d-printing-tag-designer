import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { track } from '../analytics';
import {
  isCurrentSessionAnonymous,
  MIN_PASSWORD_LENGTH,
  registerWithEmail,
  requestPasswordReset,
  saveClaimTicket,
  signInWithEmail,
  signInWithGoogle,
  updatePassword,
  type AuthUser,
} from '../backend/auth';
import { createClaimTicket } from '../backend/client';
import { currentLanguage } from '../i18n';
import { pathForLanguage } from '../i18n/languages';
import { rememberTrip, type AuthModalMode } from '../state/account';
import { pageAt } from '../state/route';
import { Dialog } from './Dialog';

interface AuthModalProps {
  mode: AuthModalMode;
  /** What the visitor was about to do, which signing in leads back to. */
  then: 'publish' | null;
  onModeChange(mode: AuthModalMode): void;
  onClose(): void;
  onSignedIn(user: AuthUser, provider: 'google' | 'email'): Promise<void>;
  onPasswordUpdated(): void;
}

/**
 * In-page pop-up for signing in (Google or email + password), creating an
 * account, and resetting a forgotten password. Loaded only inside the lazy
 * `AccountControls` chunk, so static builds never download it.
 */
export function AuthModal({ mode, then, onModeChange, onClose, onSignedIn, onPasswordUpdated }: AuthModalProps) {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  // Clear stale feedback when switching between Sign in / Create account / Forgot password.
  useEffect(() => {
    setError(null);
    setConfirmationEmail(null);
    setResetSent(false);
    setPassword('');
    setConfirmPassword('');
  }, [mode]);

  const prepareClaimTicket = async () => {
    if (!(await isCurrentSessionAnonymous())) return;
    try {
      saveClaimTicket(await createClaimTicket());
    } catch {
      // Do not block sign-in if there is no reachable API to issue a merge ticket.
    }
  };

  const onGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      await prepareClaimTicket();
      rememberTrip({ page: pageAt(window.location.pathname), then });
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.auth.googleStart'));
      setBusy(false);
    }
  };

  const onEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(t('errors.auth.enterEmail'));
      return;
    }
    if (mode === 'signup' && password.length < MIN_PASSWORD_LENGTH) {
      setError(t('errors.auth.passwordTooShort', { count: MIN_PASSWORD_LENGTH }));
      return;
    }
    if (mode === 'signin' && !password) {
      setError(t('errors.auth.enterPassword'));
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await prepareClaimTicket();
      if (mode === 'signup') {
        const result = await registerWithEmail(trimmedEmail, password);
        if (!result.alreadyRegistered) track('user_registered', { provider: 'email' });
        if (result.needsConfirmation) {
          setConfirmationEmail(trimmedEmail);
        } else if (result.user) {
          await onSignedIn(result.user, 'email');
          onClose();
        }
      } else {
        const user = await signInWithEmail(trimmedEmail, password);
        await onSignedIn(user, 'email');
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.auth.failed'));
    } finally {
      setBusy(false);
    }
  };

  const onForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError(t('errors.auth.enterEmail'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await requestPasswordReset(trimmedEmail);
      setResetSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.auth.resetEmail'));
    } finally {
      setBusy(false);
    }
  };

  const onResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(t('errors.auth.passwordTooShort', { count: MIN_PASSWORD_LENGTH }));
      return;
    }
    if (password !== confirmPassword) {
      setError(t('errors.auth.passwordsDiffer'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updatePassword(password);
      onPasswordUpdated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.auth.updatePassword'));
    } finally {
      setBusy(false);
    }
  };

  // Someone who came here on the way to publishing is told why they are asked.
  const toPublish = then === 'publish' && (mode === 'signin' || mode === 'signup');
  const title = toPublish && mode === 'signin' ? t('publish.signInTitle') : t(`auth.titles.${mode}`);

  return (
    <Dialog labelledBy="auth-modal-title" className="modal-compact auth-modal" onDismiss={busy ? undefined : onClose}>
      <div className="modal-header">
        <h2 id="auth-modal-title">{title}</h2>
        <button type="button" className="ghost" disabled={busy} onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
      <div className="modal-body">
        {toPublish && !confirmationEmail && <p>{t('publish.signInBody')}</p>}
        {confirmationEmail ? (
          <div className="auth-status" role="status">
            <p>
              <Trans i18nKey="auth.confirmSent" values={{ email: confirmationEmail }} components={{ strong: <strong className="ph-mask" /> }} />
            </p>
            <p className="hint">{t('auth.confirmHint')}</p>
            <div className="modal-footer">
              <button type="button" className="primary" onClick={onClose}>
                {t('auth.done')}
              </button>
            </div>
          </div>
        ) : resetSent ? (
          <div className="auth-status" role="status">
            <p>{t('auth.resetSent')}</p>
            <p className="hint">{t('auth.resetSentHint')}</p>
            <div className="modal-footer">
              <button type="button" className="ghost" onClick={() => onModeChange('signin')}>
                {t('auth.backToSignIn')}
              </button>
              <button type="button" className="primary" onClick={onClose}>
                {t('common.close')}
              </button>
            </div>
          </div>
        ) : mode === 'reset' ? (
          <form className="auth-form" onSubmit={(e) => void onResetSubmit(e)}>
            {error && (
              <p className="hint warning" role="alert">
                {error}
              </p>
            )}
            <div className="field">
              <label htmlFor="auth-new-password">{t('auth.newPassword')}</label>
              <input
                id="auth-new-password"
                type="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
              />
              <p className="hint">{t('auth.passwordMin', { count: MIN_PASSWORD_LENGTH })}</p>
            </div>
            <div className="field">
              <label htmlFor="auth-confirm-password">{t('auth.confirmPassword')}</label>
              <input
                id="auth-confirm-password"
                type="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
            <button type="submit" className="primary auth-submit" disabled={busy}>
              {busy ? t('auth.updating') : t('auth.updatePassword')}
            </button>
          </form>
        ) : mode === 'forgot' ? (
          <form className="auth-form" onSubmit={(e) => void onForgotSubmit(e)}>
            {error && (
              <p className="hint warning" role="alert">
                {error}
              </p>
            )}
            <p className="hint">{t('auth.forgotIntro')}</p>
            <div className="field">
              <label htmlFor="auth-forgot-email">{t('auth.email')}</label>
              <input
                id="auth-forgot-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
              />
            </div>
            <button type="submit" className="primary auth-submit" disabled={busy}>
              {busy ? t('auth.sending') : t('auth.sendReset')}
            </button>
            <button type="button" className="auth-link" disabled={busy} onClick={() => onModeChange('signin')}>
              {t('auth.backToSignIn')}
            </button>
          </form>
        ) : (
          <>
            <button type="button" className="ghost auth-google-btn" disabled={busy} onClick={() => void onGoogle()}>
              <svg viewBox="0 0 18 18" aria-hidden="true">
                <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92a8.78 8.78 0 0 0 2.68-6.62Z" />
                <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.71H.96v2.33A9 9 0 0 0 9 18Z" />
                <path fill="#FBBC05" d="M3.97 10.71A5.4 5.4 0 0 1 3.69 9c0-.59.1-1.17.28-1.71V4.96H.96a9 9 0 0 0 0 8.08l3.01-2.33Z" />
                <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A8.96 8.96 0 0 0 9 0 9 9 0 0 0 .96 4.96l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z" />
              </svg>
              {t('auth.google')}
            </button>

            <div className="auth-divider" aria-hidden="true">
              <span>{t('auth.or')}</span>
            </div>

            <div className="segmented" role="tablist" aria-label={t('auth.modeLabel')}>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                className={mode === 'signin' ? 'active' : ''}
                disabled={busy}
                onClick={() => onModeChange('signin')}
              >
                {t('auth.titles.signin')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                className={mode === 'signup' ? 'active' : ''}
                disabled={busy}
                onClick={() => onModeChange('signup')}
              >
                {t('auth.titles.signup')}
              </button>
            </div>

            <form className="auth-form" onSubmit={(e) => void onEmailSubmit(e)}>
              {error && (
                <p className="hint warning" role="alert">
                  {error}
                </p>
              )}
              <div className="field">
                <label htmlFor="auth-email">{t('auth.email')}</label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="auth-password">{t('auth.password')}</label>
                <input
                  id="auth-password"
                  type="password"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  minLength={mode === 'signup' ? MIN_PASSWORD_LENGTH : undefined}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                {mode === 'signup' && <p className="hint">{t('auth.passwordMin', { count: MIN_PASSWORD_LENGTH })}</p>}
              </div>
              {mode === 'signup' && (
                <p className="hint">
                  {t('auth.deleteAnytime')}{' '}
                  {/* In a new tab, so that what has been typed here is not lost. */}
                  <a className="text-link" href={pathForLanguage(currentLanguage(), import.meta.env.BASE_URL, 'privacy')} target="_blank" rel="noopener">
                    {t('privacy.link')}
                  </a>
                </p>
              )}
              <button type="submit" className="primary auth-submit" disabled={busy}>
                {busy ? (mode === 'signup' ? t('auth.creating') : t('auth.signingIn')) : t(`auth.titles.${mode}`)}
              </button>
              {mode === 'signin' && (
                <button type="button" className="auth-link" disabled={busy} onClick={() => onModeChange('forgot')}>
                  {t('auth.forgot')}
                </button>
              )}
            </form>
          </>
        )}
      </div>
    </Dialog>
  );
}
