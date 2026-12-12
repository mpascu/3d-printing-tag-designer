import { useEffect, useState } from 'react';
import posthog from 'posthog-js';
import {
  isCurrentSessionAnonymous,
  registerWithEmail,
  requestPasswordReset,
  saveClaimTicket,
  signInWithEmail,
  signInWithGoogle,
  updatePassword,
  type AuthUser,
} from '../backend/auth';
import { createClaimTicket } from '../backend/client';

export type AuthModalMode = 'signin' | 'signup' | 'forgot' | 'reset';

interface AuthModalProps {
  mode: AuthModalMode;
  onModeChange(mode: AuthModalMode): void;
  onClose(): void;
  onSignedIn(user: AuthUser, provider: 'google' | 'email'): Promise<void>;
  onPasswordUpdated(): void;
}

const MIN_PASSWORD_LENGTH = 8;

/**
 * In-page pop-up for signing in (Google or email + password), creating an
 * account, and resetting a forgotten password. Loaded only inside the lazy
 * `CloudControls` chunk, so static builds never download it.
 */
export function AuthModal({ mode, onModeChange, onClose, onSignedIn, onPasswordUpdated }: AuthModalProps) {
  const posthogEnabled = Boolean(import.meta.env.VITE_POSTHOG_KEY && import.meta.env.VITE_POSTHOG_HOST);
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
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start Google sign-in.');
      setBusy(false);
    }
  };

  const onEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Enter your email address.');
      return;
    }
    if (mode === 'signup' && password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (mode === 'signin' && !password) {
      setError('Enter your password.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await prepareClaimTicket();
      if (mode === 'signup') {
        const result = await registerWithEmail(trimmedEmail, password);
        if (posthogEnabled) posthog.capture('user_registered', { provider: 'email' });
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
      setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const onForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Enter your email address.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await requestPasswordReset(trimmedEmail);
      setResetSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send a reset email right now.');
    } finally {
      setBusy(false);
    }
  };

  const onResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updatePassword(password);
      onPasswordUpdated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update your password.');
    } finally {
      setBusy(false);
    }
  };

  const title =
    mode === 'signup'
      ? 'Create account'
      : mode === 'forgot'
        ? 'Reset password'
        : mode === 'reset'
          ? 'Set a new password'
          : 'Sign in';

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="modal modal-compact auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title">
        <div className="modal-header">
          <h2 id="auth-modal-title">{title}</h2>
          <button type="button" className="ghost" disabled={busy} onClick={onClose}>
            Close
          </button>
        </div>
        <div className="modal-body">
          {confirmationEmail ? (
            <div className="auth-status" role="status">
              <p>
                Check your email — we sent a confirmation link to <strong>{confirmationEmail}</strong>.
              </p>
              <p className="hint">Open the link in this browser within an hour so any designs you already saved carry over to your account.</p>
              <div className="modal-footer">
                <button type="button" className="primary" onClick={onClose}>
                  Done
                </button>
              </div>
            </div>
          ) : resetSent ? (
            <div className="auth-status" role="status">
              <p>If an account exists for that email address, a password reset link has been sent.</p>
              <p className="hint">Check your inbox and follow the link to choose a new password.</p>
              <div className="modal-footer">
                <button type="button" className="ghost" onClick={() => onModeChange('signin')}>
                  Back to sign in
                </button>
                <button type="button" className="primary" onClick={onClose}>
                  Close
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
                <label htmlFor="auth-new-password">New password</label>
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
                <p className="hint">At least {MIN_PASSWORD_LENGTH} characters.</p>
              </div>
              <div className="field">
                <label htmlFor="auth-confirm-password">Confirm password</label>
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
                {busy ? 'Updating…' : 'Update password'}
              </button>
            </form>
          ) : mode === 'forgot' ? (
            <form className="auth-form" onSubmit={(e) => void onForgotSubmit(e)}>
              {error && (
                <p className="hint warning" role="alert">
                  {error}
                </p>
              )}
              <p className="hint">Enter your email address and we will send you a link to reset your password.</p>
              <div className="field">
                <label htmlFor="auth-forgot-email">Email</label>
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
                {busy ? 'Sending…' : 'Send reset link'}
              </button>
              <button type="button" className="auth-link" disabled={busy} onClick={() => onModeChange('signin')}>
                Back to sign in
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
                Continue with Google
              </button>

              <div className="auth-divider" aria-hidden="true">
                <span>or</span>
              </div>

              <div className="segmented" role="tablist" aria-label="Account mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signin'}
                  className={mode === 'signin' ? 'active' : ''}
                  disabled={busy}
                  onClick={() => onModeChange('signin')}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  className={mode === 'signup' ? 'active' : ''}
                  disabled={busy}
                  onClick={() => onModeChange('signup')}
                >
                  Create account
                </button>
              </div>

              <form className="auth-form" onSubmit={(e) => void onEmailSubmit(e)}>
                {error && (
                  <p className="hint warning" role="alert">
                    {error}
                  </p>
                )}
                <div className="field">
                  <label htmlFor="auth-email">Email</label>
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
                  <label htmlFor="auth-password">Password</label>
                  <input
                    id="auth-password"
                    type="password"
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    minLength={mode === 'signup' ? MIN_PASSWORD_LENGTH : undefined}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  {mode === 'signup' && <p className="hint">At least {MIN_PASSWORD_LENGTH} characters.</p>}
                </div>
                {mode === 'signup' && (
                  <p className="hint">You can delete your account and stored designs at any time.</p>
                )}
                <button type="submit" className="primary auth-submit" disabled={busy}>
                  {busy ? (mode === 'signup' ? 'Creating account…' : 'Signing in…') : mode === 'signup' ? 'Create account' : 'Sign in'}
                </button>
                {mode === 'signin' && (
                  <button type="button" className="auth-link" disabled={busy} onClick={() => onModeChange('forgot')}>
                    Forgot password?
                  </button>
                )}
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
