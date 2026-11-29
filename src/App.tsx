import { useEffect } from 'react';
import { brand } from './brand';
import { usePreview } from './state/hooks';
import { useStore } from './state/store';
import { ColourPickers } from './ui/ColourPickers';
import { ExportBar } from './ui/ExportBar';
import { ExtrasPanel, ShapePanel, TextPanel } from './ui/panels';
import { partColour } from './viewer/palette';
import { Viewer } from './viewer/Viewer';

export function App() {
  const theme = useStore((s) => s.theme);
  const colours = useStore((s) => s.colours);
  const { toggleTheme, reset } = useStore.getState();
  const preview = usePreview();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brandmark">
          {/* The same drawing as the browser tab icon, so the two always match. */}
          <img className="logo" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={40} height={40} />
          <div>
            <h1>{brand.name}</h1>
            <p className="tagline">{brand.tagline}</p>
          </div>
        </div>
        <div className="topbar-actions">
          <button type="button" className="ghost" onClick={reset}>
            Start over
          </button>
          <button type="button" className="ghost" onClick={toggleTheme} aria-pressed={theme === 'dark'}>
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
        </div>
      </header>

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
              plateColour={partColour(theme, 'plate', colours.plate)}
              textColour={partColour(theme, 'text', colours.text)}
            />
            {/* Engraved tags are a single part, so there is no text colour to pick. */}
            <ColourPickers showText={preview.model.bodies.some((body) => body.name === 'text')} />
            {preview.font.loading && (
              <p className="viewer-note" role="status">
                Loading font…
              </p>
            )}
          </div>
          <ExportBar preview={preview} />
        </section>
      </main>
    </div>
  );
}
