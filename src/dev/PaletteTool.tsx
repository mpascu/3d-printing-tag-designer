import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { brand, paletteCss, type PaletteRole, type ThemePalette } from '../brand';
import { usePalette, type Palette } from '../state/palette';
import { useStore, type Theme } from '../state/store';
import './palette-tool.css';

/**
 * A floating window for trying palette colours out live. Development only:
 * App.tsx loads it behind import.meta.env.DEV, so it is not in a production build.
 *
 * Edits are kept in this browser until "Reset". To make them permanent, copy
 * the JSON and paste it over the "palette" block in brand.config.json.
 */

const STORAGE_KEY = 'tag-generator:dev-palette';
const STYLE_ID = 'dev-palette';
const THEMES: Theme[] = ['light', 'dark'];
const ROLES: { role: PaletteRole; hint: string }[] = [
  { role: 'primary', hint: 'Accents, controls, gradient start' },
  { role: 'secondary', hint: 'Download & logo gradient end' },
  { role: 'text', hint: 'Headings, labels & icons' },
  { role: 'surface', hint: 'Sidebar, header & inputs' },
  { role: 'background', hint: '3D preview backdrop' },
];
const HEX = /^#[0-9a-f]{6}$/i;

function loadTheme(saved: unknown, fallback: ThemePalette): ThemePalette {
  const result = { ...fallback };
  if (!saved || typeof saved !== 'object') return result;
  const record = saved as Partial<Record<PaletteRole, unknown>>;
  for (const { role } of ROLES) {
    const colour = record[role];
    if (typeof colour === 'string' && HEX.test(colour)) result[role] = colour;
  }
  return result;
}

function loadSaved(): Palette {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Record<Theme, unknown>>;
    return {
      light: loadTheme(saved.light, brand.palette.light),
      dark: loadTheme(saved.dark, brand.palette.dark),
    };
  } catch {
    return brand.palette;
  }
}

/** Pushes both theme palettes into the page stylesheet using the same rules as index.html. */
function applyToPage(palette: Palette) {
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    document.head.appendChild(style);
  }
  style.textContent = paletteCss(palette);
}

function formatThemeJson(themePalette: ThemePalette): string {
  return ROLES.map(({ role }) => `      "${role}": "${themePalette[role].toUpperCase()}"`).join(',\n');
}

export default function PaletteTool() {
  const palette = usePalette((s) => s.palette);
  const theme = useStore((s) => s.theme);
  const { toggleTheme } = useStore.getState();
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState(false);
  // Hex fields hold what is being typed, which may not be a full colour yet.
  const [drafts, setDrafts] = useState<Partial<Record<PaletteRole, string>>>({});
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ startX: number; startY: number; x: number; y: number } | null>(null);

  useEffect(() => {
    usePalette.setState({ palette: loadSaved() });
  }, []);

  useEffect(() => {
    applyToPage(palette);
  }, [palette]);

  useEffect(() => {
    setDrafts({});
  }, [theme]);

  const active = palette[theme];

  const selectTheme = (nextTheme: Theme) => {
    if (nextTheme !== theme) toggleTheme();
  };

  const change = (role: PaletteRole, colour: string) => {
    const next: Palette = {
      ...palette,
      [theme]: { ...palette[theme], [role]: colour },
    };
    usePalette.setState({ palette: next });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Without storage the edit still applies; it just does not survive a reload.
    }
  };

  const reset = () => {
    usePalette.setState({ palette: brand.palette });
    setDrafts({});
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Nothing was saved, so there is nothing to clear.
    }
  };

  const copy = async () => {
    const json =
      `"palette": {\n` +
      `    "light": {\n${formatThemeJson(palette.light)}\n    },\n` +
      `    "dark": {\n${formatThemeJson(palette.dark)}\n    }\n` +
      `  }`;
    await navigator.clipboard.writeText(json);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const onDragStart = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    drag.current = { startX: e.clientX, startY: e.clientY, x: offset.x, y: offset.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onDragMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) setOffset({ x: d.x + e.clientX - d.startX, y: d.y + e.clientY - d.startY });
  };

  const changed = THEMES.some((t) =>
    ROLES.some(({ role }) => palette[t][role].toLowerCase() !== brand.palette[t][role].toLowerCase()),
  );

  return (
    <aside className="palette-tool" style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }} aria-label="Palette tool (development only)">
      <div
        className="palette-tool-head"
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <span>Palette</span>
        <span className="palette-tool-badge">dev</span>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
      {open && (
        <div className="palette-tool-body">
          <div className="segmented palette-tool-themes" role="tablist" aria-label="Theme palette">
            {THEMES.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={theme === t}
                className={theme === t ? 'active' : ''}
                onClick={() => selectTheme(t)}
              >
                {t === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </div>
          {ROLES.map(({ role, hint }) => (
            <label key={role} className="palette-tool-row" title={hint}>
              <input
                type="color"
                value={active[role].toLowerCase()}
                onChange={(e) => {
                  setDrafts({ ...drafts, [role]: undefined });
                  change(role, e.target.value);
                }}
              />
              <span className="palette-tool-label">
                <span>{role}</span>
                <span className="palette-tool-hint">{hint}</span>
              </span>
              <input
                type="text"
                className="palette-tool-hex"
                value={drafts[role] ?? active[role].toUpperCase()}
                spellCheck={false}
                maxLength={7}
                aria-label={`${theme} ${role} hex value`}
                onChange={(e) => {
                  const typed = e.target.value.trim();
                  const colour = typed.startsWith('#') ? typed : `#${typed}`;
                  setDrafts({ ...drafts, [role]: HEX.test(colour) ? undefined : typed });
                  if (HEX.test(colour)) change(role, colour);
                }}
                onBlur={() => setDrafts({ ...drafts, [role]: undefined })}
              />
            </label>
          ))}
          <div className="palette-tool-actions">
            <button type="button" onClick={copy}>
              {copied ? 'Copied' : 'Copy JSON'}
            </button>
            <button type="button" onClick={reset} disabled={!changed}>
              Reset
            </button>
          </div>
          <p className="palette-tool-note">Paste the copied JSON over the palette in brand.config.json to keep it.</p>
        </div>
      )}
    </aside>
  );
}
