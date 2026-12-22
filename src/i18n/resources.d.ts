import 'i18next';
import type en from './locales/en.json';

/** Types every `t()` key from the English file, so a mistyped key fails the type check. */
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en };
  }
}
