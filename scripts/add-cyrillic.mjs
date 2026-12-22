// Adds Cyrillic letters to the typeface files in public/fonts, for the fonts
// that have them upstream. Run with `npm run fonts:cyrillic` (and as the last
// step of `npm run fonts`, whose download would otherwise drop them again).
// The results are committed, so this is only needed after changing the list
// below or re-downloading a font.
//
// The files in public/fonts came ready-converted with Latin letters only.
// Here each font's own Cyrillic is read from its @fontsource package, turned
// into the same typeface.json form, and added. Nothing already in a file is
// touched: only characters it lacks are added, so the Latin letters, and any
// design saved with them, stay exactly as they were.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'fonts');
const CDN = 'https://cdn.jsdelivr.net/npm';

// id (as in src/fonts/catalog.ts, which is also the @fontsource package name) -> pinned package version.
// These are the catalogue fonts that have a Cyrillic subset there. The version matters: it has to be
// the same design as the Latin letters already in the file, which the check below makes sure of.
// Oswald and Merriweather were redrawn in later versions, so they are pinned to the last that matches.
// Not listed: Droid Sans and Droid Serif, whose files already hold Cyrillic, and Great Vibes, whose
// Cyrillic only exists in a redrawn version that no longer matches the letters here.
const SOURCES = {
  'open-sans': '5.3.1',
  roboto: '5.3.1',
  montserrat: '5.3.1',
  raleway: '5.3.1',
  nunito: '5.3.1',
  oswald: '4.5.12',
  'playfair-display': '5.3.1',
  merriweather: '5.1.1',
  lora: '5.3.1',
  comfortaa: '5.3.1',
  pacifico: '5.3.1',
  lobster: '5.3.1',
  caveat: '5.3.1',
  'amatic-sc': '5.3.1',
  'source-code-pro': '5.3.2',
};

/** What is added: the Cyrillic blocks (Russian, Ukrainian and their neighbours) and the numero sign. */
const wanted = (code) => (code >= 0x0400 && code <= 0x052f) || code === 0x2116;

/** Letters compared with what the file already has, to be sure the source is the same design at the same size. */
const CHECK = 'HnoxAgR5';
const TOLERANCE = 0.01;

async function load(id, version, subset) {
  const url = `${CDN}/@fontsource/${id}@${version}/files/${id}-${subset}-400-normal.woff`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return opentype.parse(await res.arrayBuffer());
}

/**
 * One glyph in typeface.json form: its advance and outline in the file's
 * units. A quadratic curve is written end point first, then its control
 * point; a cubic one end point first, then both control points.
 */
function convert(glyph, scale) {
  const r = (n) => Math.round(n * scale);
  let o = '';
  let xMin = Infinity;
  let xMax = -Infinity;
  const see = (x) => {
    xMin = Math.min(xMin, x);
    xMax = Math.max(xMax, x);
  };
  for (const c of glyph.path.commands) {
    if (c.type === 'M') o += `m ${r(c.x)} ${r(c.y)} `;
    else if (c.type === 'L') o += `l ${r(c.x)} ${r(c.y)} `;
    else if (c.type === 'Q') o += `q ${r(c.x)} ${r(c.y)} ${r(c.x1)} ${r(c.y1)} `;
    else if (c.type === 'C') o += `b ${r(c.x)} ${r(c.y)} ${r(c.x1)} ${r(c.y1)} ${r(c.x2)} ${r(c.y2)} `;
    else if (c.type === 'Z') o += 'z ';
    if (c.type !== 'Z') see(r(c.x));
  }
  return { ha: r(glyph.advanceWidth), x_min: Number.isFinite(xMin) ? xMin : null, x_max: Number.isFinite(xMax) ? xMax : null, o };
}

let failed = 0;
for (const [id, version] of Object.entries(SOURCES)) {
  const file = join(OUT, `${id}.json`);
  try {
    const json = JSON.parse(await readFile(file, 'utf8'));
    const [latin, cyrillic] = await Promise.all([load(id, version, 'latin'), load(id, version, 'cyrillic')]);
    if (latin.unitsPerEm !== cyrillic.unitsPerEm) throw new Error('the Latin and Cyrillic files use different units');
    // The scale the original conversion used: 100 units of the file's resolution per 72 units of the font's em.
    const scale = (json.resolution * 100) / (cyrillic.unitsPerEm * 72);

    const compared = [...CHECK].filter((char) => json.glyphs[char] && latin.charToGlyphIndex(char) > 0);
    if (compared.length < 4) throw new Error('too few letters in common to compare with');
    const worst = Math.max(...compared.map((char) => Math.abs(latin.charToGlyph(char).advanceWidth * scale - json.glyphs[char].ha) / json.glyphs[char].ha));
    if (worst > TOLERANCE) throw new Error(`its letters are ${(worst * 100).toFixed(1)}% off the ones already in the file: not the same design or size`);

    let added = 0;
    for (let i = 0; i < cyrillic.glyphs.length; i++) {
      const glyph = cyrillic.glyphs.get(i);
      const codes = glyph.unicodes?.length ? glyph.unicodes : glyph.unicode !== undefined ? [glyph.unicode] : [];
      for (const code of codes) {
        const char = String.fromCodePoint(code);
        if (!wanted(code) || json.glyphs[char]) continue;
        json.glyphs[char] = convert(glyph, scale);
        added++;
      }
    }
    if (added > 0) await writeFile(file, JSON.stringify(json));
    const size = ((await readFile(file)).length / 1024).toFixed(0);
    console.log(`${id.padEnd(18)} +${String(added).padStart(3)} glyphs  ${size.padStart(5)} KB  (Latin check within ${(worst * 100).toFixed(2)}%)`);
  } catch (err) {
    failed++;
    console.error(`${id}: SKIPPED (${err.message})`);
  }
}
process.exit(failed ? 1 : 0);
