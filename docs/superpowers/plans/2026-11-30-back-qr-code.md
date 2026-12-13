# Back QR Code Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Inlay a QR code for `https://3dtag.app` above the "3dtag.app" text on the back of the tag, using a generic text-to-regions QR generator.

**Architecture:** `src/geometry/qr.ts` wraps `qrcode-generator` and turns any string into merged `Region`s inside a given square. `placeBackWatermark` in `src/model/build.ts` stacks that QR over the existing text and returns both as back regions, so the pocketing, bodies, preview and exporters are untouched.

**Tech Stack:** TypeScript, clipper2-ts, qrcode-generator, vitest.

**Spec:** `docs/superpowers/specs/2026-11-30-back-qr-code-design.md`

## Global Constraints

- **Do not commit.** Leave changes in the working tree; there are unrelated uncommitted changes, do not revert them.
- One new dependency only: `qrcode-generator`.
- Encoded content: `HTTPS://3DTAG.APP`. Error correction M.
- Minimum module 0.8 mm; QR side capped at 30 mm; quiet margin 2 modules; corner gap 0.03 mm.
- Warning copy, exact: `This tag is too small for the QR code on the back, so only the text was added.`
- Verify with `npm test` and `npm run typecheck`.

## Review Focus

1. Hole inside the plate on one side: back text and QR must stay clear of the hole after mirroring (mirror about the area centre, not the origin).
2. Round areas (circle, ellipse): the stacked block's corners must stay inside the outline.
3. Text-wrapping and artwork shapes (no `frame.area`, or a small one): build must not throw; QR goes in the largest squarish free rectangle or is left off with the warning.
4. Thin plate: only the existing "too thin" warning, not both.
5. Future user text: empty string and over-capacity text return `null` from `qrMatrix` instead of throwing; non-ASCII text is encoded as UTF-8.

---

### Task 1: QR generator

**Files:** create `src/geometry/qr.ts`, `tests/qr.test.ts`; modify `src/geometry/boolean.ts`, `package.json`.

**Interfaces — Produces:**
- `shrinkRegions(contours: Polygon[], distance: number): Region[]` in `boolean.ts`: union, then inset every ring by `distance` with mitred corners.
- `qrMatrix(text: string): boolean[][] | null` — `[row][col]`, row 0 at the top, `true` = dark. Picks numeric / alphanumeric / UTF-8 byte mode from the text. Null for empty or over-capacity text.
- `qrRegions(modules: boolean[][], square: { cx: number; cy: number; size: number }): Region[]` — dark modules filling the square (no quiet zone), runs merged per row, united, shrunk by `QR_CORNER_GAP = 0.03`.

- [ ] `npm install qrcode-generator`
- [ ] Tests: `HTTPS://3DTAG.APP` is 21x21 with 7x7 finder patterns top-left, top-right, bottom-left; lower-case `https://3dtag.app` is 25x25; `''` and a 5000-character string give null; regions stay within the square; a prism of the regions has `countOpenEdges` 0; total region area is within 5% of dark modules x module area.
- [ ] Implement, run `npx vitest run tests/qr.test.ts`.

### Task 2: Stack the QR over the back text

**Files:** modify `src/model/build.ts`, `tests/model.test.ts`.

**Interfaces — Consumes:** `qrMatrix`, `qrRegions`. **Produces:** `placeBackWatermark(...)` returns `{ regions: Region[]; warning: string | null }`.

Layout, for an area with `availW`, `availH` after padding (both divided by sqrt 2 when `area.round`), `n` modules:
- `minSpan = 0.8 * (n + 4)`; the QR span covers a 2-module margin above and below the code.
- Text height = `min(natural height at 6 mm cap, 25% of availH)`, reduced as far as 2.5 mm if that is what lets the QR reach `minSpan`; otherwise no QR.
- `span = min(availW, availH - textH, 30 * (n + 4) / n)`, `side = span * n / (n + 4)`.
- Block centred in the area; QR on top, text centred below.
- Candidate areas: `frame.area` and `largestInscribedRect(frame.outline, holeKeepOut, { aspect: 0.8, ... })`; use the one giving the larger module.
- No QR fits: text-only layout as before, plus the warning (only reported when the back inlay itself was made).
- Mirror text and QR about the chosen area's `cx`.

- [ ] Tests: 60x30 rectangle with `backWatermark` in all three modes: no warnings, bodies closed, text body has more triangles than the same tag at 60x20; default 60x20: warnings equal the QR warning exactly and the text inlay is present; 60x30 with a hole on the right: no back-inlay vertex within the hole radius of the hole centre; circle and a wrap shape build closed bodies without throwing; thin plate still gives exactly one warning.
- [ ] Implement, run `npm test` and `npm run typecheck`.
