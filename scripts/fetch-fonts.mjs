// Downloads the typeface JSON files used by the app into public/fonts.
// Run with `npm run fonts`. The results are committed, so this is only needed
// when adding a font or bumping a pinned version.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'fonts');
const CDN = 'https://cdn.jsdelivr.net/npm';
const THREE_FONTS = `${CDN}/three@0.160.0/examples/fonts`;
const google = (pkg, version) => `${CDN}/@compai/font-${pkg}@${version}/data/typefaces/normal-400.json`;

// id -> source URL. Ids must match src/fonts/catalog.ts.
const SOURCES = {
  poppins: google('poppins', '0.0.3'),
  'open-sans': google('open-sans', '0.0.4'),
  roboto: google('roboto', '0.0.4'),
  montserrat: google('montserrat', '0.0.4'),
  lato: google('lato', '0.0.3'),
  raleway: google('raleway', '0.0.4'),
  nunito: google('nunito', '0.0.4'),
  oswald: google('oswald', '0.0.4'),
  'playfair-display': google('playfair-display', '0.0.4'),
  merriweather: google('merriweather', '0.0.4'),
  lora: google('lora', '0.0.4'),
  'source-code-pro': google('source-code-pro', '0.0.4'),
  pacifico: google('pacifico', '0.0.4'),
  lobster: google('lobster', '0.0.4'),
  'dancing-script': google('dancing-script', '0.0.3'),
  'kaushan-script': google('kaushan-script', '0.0.3'),
  'great-vibes': google('great-vibes', '0.0.3'),
  yellowtail: google('yellowtail', '0.0.3'),
  caveat: google('caveat', '0.0.4'),
  'permanent-marker': google('permanent-marker', '0.0.3'),
  'indie-flower': google('indie-flower', '0.0.3'),
  'amatic-sc': google('amatic-sc', '0.0.4'),
  'shadows-into-light': google('shadows-into-light', '0.0.3'),
  'bebas-neue': google('bebas-neue', '0.0.3'),
  anton: google('anton', '0.0.3'),
  righteous: google('righteous', '0.0.3'),
  bangers: google('bangers', '0.0.3'),
  'fredoka-one': google('fredoka-one', '0.0.3'),
  comfortaa: google('comfortaa', '0.0.4'),
  'abril-fatface': google('abril-fatface', '0.0.3'),
  'alfa-slab-one': google('alfa-slab-one', '0.0.3'),
  'luckiest-guy': google('luckiest-guy', '0.0.3'),
  bungee: google('bungee', '0.0.3'),
  cinzel: google('cinzel', '0.0.3'),
  'black-ops-one': google('black-ops-one', '0.0.3'),
  'stardos-stencil': google('stardos-stencil', '0.0.3'),
  orbitron: google('orbitron', '0.0.3'),
  'special-elite': google('special-elite', '0.0.3'),
  creepster: google('creepster', '0.0.3'),
  helvetiker: `${THREE_FONTS}/helvetiker_regular.typeface.json`,
  'helvetiker-bold': `${THREE_FONTS}/helvetiker_bold.typeface.json`,
  optimer: `${THREE_FONTS}/optimer_regular.typeface.json`,
  gentilis: `${THREE_FONTS}/gentilis_regular.typeface.json`,
  'droid-sans': `${THREE_FONTS}/droid/droid_sans_regular.typeface.json`,
  'droid-serif': `${THREE_FONTS}/droid/droid_serif_regular.typeface.json`,
};

await mkdir(OUT, { recursive: true });
let failed = 0;
for (const [id, url] of Object.entries(SOURCES)) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (!json.glyphs || !json.resolution) throw new Error('not a typeface.json file');
    // Re-serialise compactly; keeps only what three's Font reader needs.
    const slim = {
      glyphs: json.glyphs,
      familyName: json.familyName,
      ascender: json.ascender,
      descender: json.descender,
      underlinePosition: json.underlinePosition,
      underlineThickness: json.underlineThickness,
      boundingBox: json.boundingBox,
      resolution: json.resolution,
      original_font_information: json.original_font_information,
    };
    const body = JSON.stringify(slim);
    await writeFile(join(OUT, `${id}.json`), body);
    console.log(`${id.padEnd(18)} ${(body.length / 1024).toFixed(0).padStart(5)} KB  ${Object.keys(json.glyphs).length} glyphs`);
  } catch (err) {
    failed++;
    console.error(`${id}: FAILED (${err.message}) ${url}`);
  }
}
process.exit(failed ? 1 : 0);
