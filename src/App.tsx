import { lazy, Suspense, useEffect } from 'react';
import posthog from 'posthog-js';
import { brand, logoDataUri } from './brand';
import { triangleCount } from './export/stl';
import { usePreview } from './state/hooks';
import { usePalette } from './state/palette';
import { useStore } from './state/store';
import { ColourPickers } from './ui/ColourPickers';
import { ExportBar } from './ui/ExportBar';
import { ExtrasPanel, ShapePanel, TextPanel } from './ui/panels';
import { partColour } from './viewer/palette';
import { Viewer } from './viewer/Viewer';

const mm = (v: number) => (Math.round(v * 10) / 10).toString();

/** A floating window for trying palette colours out. Development only: a production build leaves it out. */
const PaletteTool = import.meta.env.DEV ? lazy(() => import('./dev/PaletteTool')) : null;
/** Connected-mode controls (Save, My designs, share links). Static builds leave them out. */
const CloudControls = import.meta.env.VITE_API_URL ? lazy(() => import('./ui/CloudControls')) : null;

export function App() {
  const posthogEnabled = Boolean(import.meta.env.VITE_POSTHOG_KEY && import.meta.env.VITE_POSTHOG_HOST);
  const theme = useStore((s) => s.theme);
  // Fixed outside development, where the palette tool can change it live.
  const palette = usePalette((s) => s.palette);
  const themePalette = palette[theme];
  const colours = useStore((s) => s.colours);
  const shapeId = useStore((s) => s.spec.shape.id);
  const notice = useStore((s) => s.notice);
  const { toggleTheme, reset, setNotice } = useStore.getState();
  const preview = usePreview();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.setAttribute('href', logoDataUri(themePalette));
  }, [themePalette]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brandmark">
          {/* The same drawing as the browser tab icon, so the two always match. */}
          <img className="logo" src={logoDataUri(themePalette)} alt="" width={40} height={40} />
          <div>
            <h1>{brand.name}</h1>
            <p className="tagline">{brand.tagline}</p>
          </div>
        </div>
        <div className="topbar-actions">
          {CloudControls && (
            <Suspense fallback={null}>
              <CloudControls />
            </Suspense>
          )}
          <button
            type="button"
            className="ghost"
            onClick={() => {
              reset();
              if (posthogEnabled) posthog.capture('design_reset');
            }}
          >
            Start over
          </button>
          <button
            type="button"
            className="ghost icon-only"
            onClick={() => {
              const nextTheme = theme === 'dark' ? 'light' : 'dark';
              toggleTheme();
              if (posthogEnabled) posthog.capture('theme_changed', { theme: nextTheme });
            }}
            aria-pressed={theme === 'dark'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          >
            {theme === 'dark' ? (
              <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="8" cy="8" r="3" />
                <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.06 1.06M11.54 11.54l1.06 1.06M12.6 3.4l-1.06 1.06M4.46 11.54L3.4 12.6" />
              </svg>
            ) : (
              <svg className="icon-stroke" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M13.5 9.8A5.5 5.5 0 0 1 6.2 2.5a5.5 5.5 0 1 0 7.3 7.3Z" />
              </svg>
            )}
          </button>
          <a
            className="ghost icon-only"
            href="https://github.com/mpascu/3d-printing-tag-designer"
            target="_blank"
            rel="noreferrer noopener"
            aria-label="GitHub repository"
            title="GitHub repository"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
            </svg>
          </a>
        </div>
      </header>

      {notice && (
        <div className="notice" role="alert">
          <p>{notice}</p>
          <button type="button" className="ghost" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      <main className="workspace">
        <aside className="sidebar" aria-label="Tag settings">
          <ShapePanel />
          <TextPanel preview={preview} />
          <ExtrasPanel />
        </aside>
        <section className="stage" aria-label="Preview and download">
          <div className="viewer">
            <Viewer
              model={preview.model}
              theme={theme}
              plateColour={partColour(theme, 'plate', colours.plate, shapeId)}
              textColour={partColour(theme, 'text', colours.text, shapeId)}
            />
            {/* Engraved tags are a single part, so there is no text colour to pick. */}
            <div className="viewer-hud">
              <ColourPickers showText={preview.model.bodies.some((body) => body.name === 'text')} />
              <div className="viewer-stats" aria-label="Model dimensions">
                <span className="dimensions">
                  {mm(preview.model.size.x)} × {mm(preview.model.size.y)} × {mm(preview.model.size.z)} mm
                </span>
                <span className="hint triangles">{triangleCount(preview.model.bodies).toLocaleString()} triangles</span>
              </div>
            </div>
            {preview.font.loading && (
              <p className="viewer-note" role="status">
                Loading font…
              </p>
            )}
          </div>
          <ExportBar preview={preview} />
        </section>
      </main>
      {PaletteTool && (
        <Suspense fallback={null}>
          <PaletteTool />
        </Suspense>
      )}
    </div>
  );
}
