# Bundled fonts

These are `typeface.json` files: font outlines converted to a JSON format the
app reads directly. They are downloaded by `scripts/fetch-fonts.mjs`
(`npm run fonts`), which records the exact source of each file.

| Files | Source |
|---|---|
| every file not listed in the next row | `@compai/font-*` packages on npm (the packages are MIT; the typefaces themselves come from Google Fonts and keep their own open licences) |
| helvetiker, helvetiker-bold, optimer, gentilis, droid-sans, droid-serif | the three.js repository, `examples/fonts` (see the LICENSE and README files in that folder upstream) |
| the Cyrillic letters in open-sans, roboto, montserrat, raleway, nunito, oswald, playfair-display, merriweather, lora, comfortaa, pacifico, lobster, caveat, amatic-sc and source-code-pro | the same typefaces' Cyrillic, from `@fontsource/*` packages on npm, converted and added by `scripts/add-cyrillic.mjs` (`npm run fonts:cyrillic`), which records the exact version of each. The Latin letters in those files are untouched |

Before shipping this commercially, check each typeface's licence at its source.
