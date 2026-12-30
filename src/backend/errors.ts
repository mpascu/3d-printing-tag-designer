import i18n from '../i18n';
import en from '../i18n/locales/en.json';

/** What to say when a request fails with nothing better to go on: one key per kind of request. */
export type FallbackKey = `errors.${Exclude<keyof typeof en.errors, 'api' | 'status' | 'auth'>}`;

type KnownCode = keyof typeof en.errors.api;
const isKnownCode = (code: string): code is KnownCode => Object.hasOwn(en.errors.api, code);

/** Limits that signing in raises. Someone who has not signed in is told so, instead of only being told to make room. */
const WHEN_ANONYMOUS = { 'design-limit': 'design-limit-anonymous', 'user-limit': 'user-limit-anonymous', 'change-limit': 'change-limit-anonymous' } as const;
const hasAnonymousWording = (code: string): code is keyof typeof WHEN_ANONYMOUS => Object.hasOwn(WHEN_ANONYMOUS, code);

/**
 * The words for a failed request, in the visitor's language. The server
 * answers in English with a stable code, so the code is what gets translated:
 * a code the app has its own words for, else the kind of failure the status
 * says it was, else whatever the server said, else the caller's own fallback.
 */
export function apiErrorText(
  code: string,
  status: number,
  serverMessage: string | null,
  fallbackKey: FallbackKey,
  who: { anonymous?: boolean } = {},
): string {
  if (who.anonymous && hasAnonymousWording(code)) return i18n.t(`errors.api.${WHEN_ANONYMOUS[code]}`);
  if (isKnownCode(code)) return i18n.t(`errors.api.${code}`);
  if (status === 401 || status === 404 || status === 429) return i18n.t(`errors.status.${status}`);
  if (status >= 500) return i18n.t('errors.status.server');
  return serverMessage?.trim() || i18n.t(fallbackKey);
}
