import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { brand, logoDataUri } from '../brand';
import { usePalette, type Palette, type PaletteRole } from '../state/palette';
import './palette-tool.css';

/**
 * A floating window for trying palette colours out live. Development only:
 * App.tsx loads it behind import.meta.env.DEV, so it is not in a production build.
 *
 * Edits are kept in this browser until "Reset". To make them permanent, copy
 * the JSON and paste it over the "palette" block in brand.config.json.
 */

const STORAGE_KEY = 'tag-generator:dev-palette';
const ROLES = Object.keys(brand.palette) as PaletteRole[];
const HEX = /^#[0-9a-f]{6}$/i;

function loadSaved(): Palette {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Palette>;
    const palette = { ...brand.palette };
    for (const role of ROLES) {
      const colour = saved[role];
      if (typeof colour === 'string' && HEX.test(colour)) palette[role] = colour;
    }
    return palette;
  } catch {
    return brand.palette;
  }
}

/** Pushes a palette to everything outside React: the stylesheet's variables and the browser tab icon. */
function applyToPage(palette: Palette) {
  for (const role of ROLES) document.documentElement.style.setProperty(`--brand-${role}`, palette[role]);
  document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.setAttribute('href', logoDataUri(palette));
}

export default function PaletteTool() {
  const palette = usePalette((s) => s.palette);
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

  const change = (role: PaletteRole, colour: string) => {
    const next = { ...palette, [role]: colour };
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
    const lines = ROLES.map((role) => `    "${role}": "${palette[role].toUpperCase()}"`).join(',\n');
    await navigator.clipboard.writeText(`"palette": {\n${lines}\n  }`);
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

  const changed = ROLES.some((role) => palette[role].toLowerCase() !== brand.palette[role].toLowerCase());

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
          {ROLES.map((role) => (
            <label key={role} className="palette-tool-row">
              <input type="color" value={palette[role].toLowerCase()} onChange={(e) => { setDrafts({ ...drafts, [role]: undefined }); change(role, e.target.value); }} />
              <span>{role}</span>
              <input
                type="text"
                className="palette-tool-hex"
                value={drafts[role] ?? palette[role].toUpperCase()}
                spellCheck={false}
                maxLength={7}
                aria-label={`${role} hex value`}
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
