import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-semi-condensed/500.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/barlow-semi-condensed/700.css';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import posthog from 'posthog-js';
import { App } from './App';
import i18n, { currentPage, initI18n, wantedLanguage } from './i18n';
import { useStore } from './state/store';
import './styles/app.css';

/** The privacy page is at an address of its own, and is fetched only there. */
const PrivacyPage = lazy(() => import('./ui/PrivacyPage'));
const page = currentPage();

const posthogKey = import.meta.env.VITE_POSTHOG_KEY;
const posthogHost = import.meta.env.VITE_POSTHOG_HOST;

if (posthogKey && posthogHost) {
  posthog.init(posthogKey, {
    api_host: posthogHost,
    capture_exceptions: {
      capture_unhandled_errors: true,
      capture_unhandled_rejections: true,
      capture_console_errors: false,
    },
    logs: {
      serviceName: 'tag-generator-web',
      environment: import.meta.env.PROD ? 'production' : 'development',
    },
  });
  // Straight away, before the first page view is sent, so that it carries the language too.
  posthog.register({ ui_language: wantedLanguage() });
} else if (import.meta.env.DEV) {
  const missingVariable = posthogKey ? 'VITE_POSTHOG_HOST' : 'VITE_POSTHOG_KEY';
  console.error(
    `${missingVariable} variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once ${missingVariable} is configured`,
  );
}

/**
 * The visitor's language is in place before anything is drawn, so no other
 * language flashes by first. A function rather than a top-level `await`,
 * which would make the bundler split the app into chunks loaded in sequence.
 */
async function start(): Promise<void> {
  try {
    const language = await initI18n();
    // A design nobody has touched yet shows its sample in the visitor's language, and follows a change of language.
    // Only in the app: giving the design its sample stores it, and reading the privacy page should store nothing.
    if (page === 'app') {
      useStore.getState().reseed();
      i18n.on('languageChanged', () => useStore.getState().reseed());
    }
    if (posthogKey && posthogHost) {
      // Again, in case the language wanted could not be loaded and the app started in English.
      posthog.register({ ui_language: language });
      i18n.on('languageChanged', (next) => posthog.register({ ui_language: next }));
    }
  } catch (err) {
    // Nothing above is worth a blank page: the app is drawn regardless, in English at worst.
    console.error(err);
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      {page === 'privacy' ? (
        <Suspense fallback={null}>
          <PrivacyPage />
        </Suspense>
      ) : (
        <App />
      )}
    </StrictMode>,
  );
}

void start();
