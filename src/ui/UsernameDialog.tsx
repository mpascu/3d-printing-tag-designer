import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
import { ApiError } from '../backend/client';
import { useAccount } from '../state/account';
import { loadUsername, saveUsername } from '../state/username';
import { Dialog } from './Dialog';

/**
 * Choosing the name to publish under: after signing in for the first time, or
 * on the way to publishing, which goes on once there is one.
 */
export default function UsernameDialog() {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => useAccount.setState({ naming: false, publishing: false });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await saveUsername(name.trim());
      track('username_chosen');
    } catch (err) {
      // Chosen in another tab: that one it is.
      if (err instanceof ApiError && err.code === 'username-set') await loadUsername().catch(() => {});
      setError(err instanceof Error && err.message ? err.message : t('errors.username'));
      setBusy(false);
    }
  };

  return (
    <Dialog labelledBy="username-title" className="modal-compact">
      <div className="modal-header">
        <h2 id="username-title">{t('username.title')}</h2>
      </div>
      <form className="modal-body" onSubmit={(e) => void onSubmit(e)}>
        <p>{t('username.body')}</p>
        <div className="field">
          <label htmlFor="username">{t('username.label')}</label>
          <input
            id="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            required
            maxLength={20}
            value={name}
            aria-describedby="username-hint"
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
          />
          <p id="username-hint" className="hint">
            {t('username.hint')}
          </p>
        </div>
        {error && (
          <p className="hint warning" role="alert">
            {error}
          </p>
        )}
        <div className="modal-footer">
          <button type="button" className="ghost" disabled={busy} onClick={close}>
            {t('username.later')}
          </button>
          <button type="submit" className="primary" disabled={busy || name.trim() === ''}>
            {busy ? t('designs.saving') : t('username.save')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
