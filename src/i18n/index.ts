import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { brand } from '../brand';
import { addressFor, DEFAULT_LANGUAGE, isLanguageId, LANGUAGES, pageFromPath, resolveLanguage, type LanguageId, type PageId } from './languages';
import en from './locales/en.json';
import { pageTitle } from './page';

/**
 * The interface's translations. English is part of the app and is ready as
 * soon as this module is loaded, so `t()` always has an answer; every other
 * language is a file of its own, fetched when it is first wanted.
 *
 * Only the interface uses this module. Code that the backend also builds
 * (the model, shapes, geometry, fonts, exporters and viewer) must not import
 * it: that code returns codes or takes its text as props.
 */
const NAMESPACE = 'translation';
/** Where the visitor's own choice of language is kept. */
export const STORAGE_KEY = 'tag-generator:lang';

void i18n.use(initReactI18next).init({
  lng: DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: LANGUAGES.map((l) => l.id),
  // Without this, `pt-BR` would also look for a `pt` file that does not exist.
  load: 'currentOnly',
  resources: { [DEFAULT_LANGUAGE]: { [NAMESPACE]: en } },
  // React escapes what it renders.
  interpolation: { escapeValue: false },
  react: { useSuspense: false },
  initAsync: false,
});

export default i18n;

export type LoadLanguage = (id: LanguageId) => Promise<Record<string, unknown>>;

const files = import.meta.glob<{ default: Record<string, unknown> }>(['./locales/*.json', '!./locales/en.json']);

const loadFile: LoadLanguage = async (id) => {
  const load = files[`./locales/${id}.json`];
  if (!load) throw new Error(`There is no language file for "${id}".`);
  return (await load()).default;
};

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The language the visitor chose before, as it was stored. It may be anything; `resolveLanguage` checks it. */
export function readSavedLanguage(storage: Pick<Storage, 'getItem'> | null = browserStorage()): string | null {
  try {
    return storage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

/** How long a language file may take before the app goes on without it. Nothing is drawn while it is awaited. */
const LOAD_LIMIT_MS = 8000;

/**
 * Makes sure a language's words are in memory, fetching its file if this is
 * the first time. False when the file could not be fetched, or took too long.
 */
async function ensureLoaded(id: LanguageId, load: LoadLanguage, limitMs: number): Promise<boolean> {
  if (id === DEFAULT_LANGUAGE || i18n.hasResourceBundle(id, NAMESPACE)) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const tooLate = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('The language file took too long.')), limitMs);
    });
    i18n.addResourceBundle(id, NAMESPACE, await Promise.race([load(id), tooLate]), true, true);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Makes a language the active one as the app starts. Returns the language now
 * in use: English when the file could not be fetched, so that a visitor who is
 * offline, or on a connection that has stalled, still gets the app.
 */
export async function startLanguage(wanted: LanguageId, load: LoadLanguage = loadFile, limitMs = LOAD_LIMIT_MS): Promise<LanguageId> {
  const id = (await ensureLoaded(wanted, load, limitMs)) ? wanted : DEFAULT_LANGUAGE;
  if (i18n.language !== id) await i18n.changeLanguage(id);
  return id;
}

export function currentLanguage(): LanguageId {
  return isLanguageId(i18n.language) ? i18n.language : DEFAULT_LANGUAGE;
}

/**
 * The language the visitor should get, worked out from the address, their
 * earlier choice and their browser, before any file is fetched. English when
 * the browser cannot be asked.
 */
export function wantedLanguage(): LanguageId {
  try {
    return resolveLanguage({
      pathname: window.location.pathname,
      base: import.meta.env.BASE_URL,
      saved: readSavedLanguage(),
      browser: navigator.languages?.length ? navigator.languages : [navigator.language],
    });
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

/** The page the address names: the app, or a page of text beside it. The app when the browser cannot be asked. */
export function currentPage(): PageId {
  try {
    return pageFromPath(window.location.pathname, import.meta.env.BASE_URL);
  } catch {
    return 'app';
  }
}

/** Keeps the page itself in step with the language: its `lang`, its tab title, its description and, when asked, its address. */
function applyPage(id: LanguageId, moveAddress: boolean): void {
  if (typeof document === 'undefined') return;
  const page = currentPage();
  const words = page === 'app' ? 'brand' : page === 'privacy' ? 'privacy' : (`pages.${page}` as const);
  document.documentElement.lang = id;
  document.title = pageTitle({ name: brand.name, title: i18n.t(`${words}.title`) });
  document.querySelector('meta[name="description"]')?.setAttribute('content', i18n.t(`${words}.description`));
  if (!moveAddress) return;
  const next = addressFor(id, window.location, import.meta.env.BASE_URL);
  // Replaced, not pushed: a change of language is not a step to go back through.
  if (next !== null) window.history.replaceState(window.history.state, '', next);
}

/** For a move to another page without a reload: gives the tab the new page's title. */
export const pageChanged = (): void => applyPage(currentLanguage(), false);

/**
 * Works out the visitor's language when the app starts and makes it active
 * before anything is drawn. The address is moved to the language's own only
 * when its file loaded, so a failed load can be retried by reloading.
 */
export async function initI18n(): Promise<LanguageId> {
  try {
    const wanted = wantedLanguage();
    const id = await startLanguage(wanted);
    applyPage(id, id === wanted);
    return id;
  } catch {
    // Whatever went wrong, the app can still start: English is always in memory.
    return currentLanguage();
  }
}

/** Saves the language now in use as the visitor's choice, so they come back to it. */
export function rememberLanguage(): void {
  try {
    browserStorage()?.setItem(STORAGE_KEY, currentLanguage());
  } catch {
    // Storage is switched off or full; the choice lasts for this visit only.
  }
}

/**
 * Switches language in place. With `remember`, the switch is the visitor's own
 * choice and is kept. Returns the language now in use: when the new one's file
 * cannot be fetched nothing changes, because swapping a working language for
 * English is not what was asked for.
 */
export async function setLanguage(wanted: LanguageId, options: { remember?: boolean; load?: LoadLanguage } = {}): Promise<LanguageId> {
  if (!(await ensureLoaded(wanted, options.load ?? loadFile, LOAD_LIMIT_MS))) return currentLanguage();
  if (i18n.language !== wanted) await i18n.changeLanguage(wanted);
  if (options.remember) rememberLanguage();
  applyPage(wanted, true);
  return wanted;
}
