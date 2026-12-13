import { useMemo } from 'react';
import type { DesignSummary } from '../backend/client';
import { FONT_IDS } from '../fonts/catalog';
import { bounds, circlePolygon, type Polygon } from '../geometry/polygon';
import { frameOf } from '../model/build';
import { sanitizeSpec } from '../model/spec';
import { parseLines } from '../model/text';
import { customShape, getShape, hasShape, registerArtwork, shapeIcon, unregisterArtwork } from '../shapes/registry';
import { useStore } from '../state/store';
import { partColour } from '../viewer/palette';

const W = 104;
const H = 68;
const PAD = 6;

interface ComputedPreview {
  platePath: string;
  borderPath: string | null;
  borderMatchesText: boolean;
  artworkPath: string | null;
  plateColour: string;
  textColour: string;
  lines: Array<{ text: string; x: number; y: number; size: number; anchor: 'start' | 'middle' | 'end' }>;
  clipPath: string;
}

/**
 * Renders a crisp 2D preview thumbnail for a saved design in the My designs
 * gallery. Built strictly from computed polygons and colour tokens; raw SVG
 * artwork markup is never inserted into the page.
 */
export function DesignPreview({ design }: { design: DesignSummary }) {
  const theme = useStore((s) => s.theme);

  const preview = useMemo<ComputedPreview | null>(() => {
    if (!design.spec) return null;

    let tempId: string | null = null;
    try {
      const extraShape = design.artwork ? customShape(design.artwork) : undefined;
      let specIn = design.spec;
      if (extraShape && !hasShape(extraShape.id)) {
        tempId = registerArtwork(design.artwork!, { listed: false });
        specIn = { ...design.spec, shape: { ...design.spec.shape, id: tempId } };
      }

      const spec = sanitizeSpec(specIn, FONT_IDS, extraShape);
      const def = getShape(spec.shape.id);
      const frame = frameOf(spec);
      const b = bounds(frame.outline);
      if (b.w <= 0 || b.h <= 0) return null;

      const k = Math.min((W - PAD * 2) / b.w, (H - PAD * 2) / b.h);
      const sx = (x: number) => W / 2 + (x - b.cx) * k;
      const sy = (y: number) => H / 2 - (y - b.cy) * k;
      const ringToD = (ring: Polygon) =>
        ring.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.x).toFixed(1)} ${sy(p.y).toFixed(1)}`).join('') + 'Z';

      const outerD = ringToD(frame.outline);
      const holeD = frame.hole ? ` ${ringToD(circlePolygon(frame.hole.x, frame.hole.y, frame.hole.r, 24))}` : '';
      const platePath = outerD + holeD;

      const borderPath = frame.hasBorder ? `${outerD} ${ringToD(frame.inner)}` : null;

      let artworkPath: string | null = null;
      if (def.artwork) {
        const { regions } = def.artwork(spec.shape.params);
        const { x: dx, y: dy } = frame.shift;
        const shifted = (ring: Polygon) => (dx || dy ? ring.map((p) => ({ x: p.x + dx, y: p.y + dy })) : ring);
        const d = regions.flatMap((r) => [ringToD(shifted(r.outer)), ...r.holes.map((h) => ringToD(shifted(h)))]).join(' ');
        if (d) artworkPath = d;
      }

      const plateColour = partColour(theme, 'plate', design.colours?.plate ?? null, spec.shape.id);
      const textColour = partColour(theme, 'text', design.colours?.text ?? null, spec.shape.id);

      const rawLines = parseLines(spec.text.content);
      const lines: ComputedPreview['lines'] = [];
      if (rawLines.length > 0) {
        const area = frame.area ?? { cx: b.cx, cy: b.cy, w: b.w * 0.72, h: b.h * 0.56 };
        const areaW = Math.max(8, area.w * k - spec.text.padding * k * 1.2);
        const areaH = Math.max(8, area.h * k - 4);
        const totalUnits = rawLines.reduce((sum, l) => sum + l.scale, 0) + Math.max(0, rawLines.length - 1) * 0.25;
        const maxLineChars = Math.max(...rawLines.map((l) => l.text.length * l.scale * 0.58), 1);
        const baseSize = Math.max(5.5, Math.min(spec.text.size * k, areaH / totalUnits, areaW / maxLineChars, 17));
        const gap = baseSize * 0.25;
        const totalH = rawLines.reduce((sum, l) => sum + baseSize * l.scale, 0) + gap * (rawLines.length - 1);
        const anchor: 'start' | 'middle' | 'end' = spec.text.align === 'left' ? 'start' : spec.text.align === 'right' ? 'end' : 'middle';
        const tx =
          anchor === 'start'
            ? sx(area.cx) - areaW / 2
            : anchor === 'end'
              ? sx(area.cx) + areaW / 2
              : sx(area.cx);
        let yCursor = sy(area.cy + spec.text.offsetY * 0.5) - totalH / 2;
        for (const l of rawLines) {
          const sz = Math.max(4.5, baseSize * l.scale);
          lines.push({ text: l.text, x: tx, y: yCursor + sz * 0.82, size: sz, anchor });
          yCursor += sz + gap;
        }
      }

      return {
        platePath,
        borderPath,
        borderMatchesText: spec.border.matchTextColour,
        artworkPath,
        plateColour,
        textColour,
        lines,
        clipPath: outerD,
      };
    } catch {
      return null;
    } finally {
      if (tempId) unregisterArtwork(tempId);
    }
  }, [design.spec, design.colours, design.artwork, theme]);

  if (!preview) {
    // Graceful fallback if the API has not returned spec details (e.g. older backend build).
    const fallbackIcon = shapeIcon(design.shapeId, 48);
    return (
      <div className="design-thumb" aria-hidden="true">
        <svg viewBox="0 0 48 48" className="design-thumb-fallback">
          <path d={fallbackIcon} />
        </svg>
      </div>
    );
  }

  const clipId = `dp-${design.id.replace(/[^a-z0-9]/gi, '').slice(0, 12)}`;

  return (
    <div className="design-thumb" aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${H}`} className="design-thumb-svg">
        <defs>
          <clipPath id={clipId}>
            <path d={preview.clipPath} />
          </clipPath>
        </defs>
        <path d={preview.platePath} fill={preview.plateColour} fillRule="evenodd" className="design-thumb-plate" />
        {preview.borderPath && (
          <path
            d={preview.borderPath}
            fill={preview.borderMatchesText ? preview.textColour : preview.plateColour}
            fillRule="evenodd"
            opacity={preview.borderMatchesText ? 0.95 : 0.7}
          />
        )}
        <g clipPath={`url(#${clipId})`}>
          {preview.artworkPath && <path d={preview.artworkPath} fill={preview.textColour} fillRule="evenodd" />}
          {preview.lines.map((l, i) => (
            <text
              key={i}
              x={l.x}
              y={l.y}
              fill={preview.textColour}
              fontSize={l.size}
              fontWeight={600}
              textAnchor={l.anchor}
              className="design-thumb-text"
            >
              {l.text}
            </text>
          ))}
        </g>
      </svg>
    </div>
  );
}
