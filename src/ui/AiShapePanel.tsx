import { useEffect, useMemo, useState } from 'react';
import posthog from 'posthog-js';
import {
  ApiError,
  generateArtwork,
  getQuota,
  keepGeneratedArtwork,
  listKeptArtworks,
  unkeepGeneratedArtwork,
  type GeneratedArtwork,
  type QuotaStatus,
} from '../backend/client';
import { bounds, type Polygon } from '../geometry/polygon';
import { keepArtwork as keepArtworkLocally } from '../shapes/custom';
import {
  artworkOf,
  customShapeId,
  defaultParams,
  getShape,
  outlineOf,
  registerArtwork,
  shapeIcon,
  unregisterArtwork,
} from '../shapes/registry';
import { useStore } from '../state/store';

const MIN_PROMPT = 3;
const MAX_PROMPT = 300;
const PREVIEW_W = 200;
const PREVIEW_H = 124;
const PREVIEW_PAD = 10;

/**
 * Turns computed plate and artwork polygons into safe SVG path data in one
 * shared box. Generated SVG markup is never inserted into the page.
 */
function previewPaths(shapeId: string): { plate: string; artwork: string } | null {
  try {
    const params = defaultParams(shapeId);
    const plate = outlineOf(shapeId, params);
    const art = getShape(shapeId).artwork?.(params).regions ?? [];
    const b = bounds(plate);
    if (b.w <= 0 || b.h <= 0) return null;
    const k = Math.min((PREVIEW_W - PREVIEW_PAD * 2) / b.w, (PREVIEW_H - PREVIEW_PAD * 2) / b.h);
    const ringToD = (ring: Polygon) =>
      ring
        .map((p, i) => {
          const x = PREVIEW_W / 2 + (p.x - b.cx) * k;
          const y = PREVIEW_H / 2 - (p.y - b.cy) * k;
          return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join('') + 'Z';
    const artD = art.flatMap((r) => [ringToD(r.outer), ...r.holes.map(ringToD)]).join(' ');
    return { plate: ringToD(plate), artwork: artD };
  } catch {
    return null;
  }
}

function registerAndCache(item: GeneratedArtwork): string {
  const record = { id: item.id, svg: item.svg, name: item.name, size: item.size, holeAnchors: item.holeAnchors };
  const shapeId = registerArtwork(record);
  const kept = artworkOf(shapeId) ?? record;
  const currentShapeId = useStore.getState().spec.shape.id;
  const pinned = currentShapeId.startsWith('art:') ? currentShapeId.slice(4) : null;
  for (const dropped of keepArtworkLocally(kept, pinned)) unregisterArtwork(customShapeId(dropped));
  return shapeId;
}

function formatReset(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }).format(new Date(iso));
  } catch {
    return '00:00 UTC';
  }
}

/**
 * Connected-mode AI shape generator panel. Loaded lazily inside `ShapePanel`
 * only when `VITE_API_URL` is configured, so static builds never download it.
 */
export default function AiShapePanel() {
  const posthogEnabled = Boolean(import.meta.env.VITE_POSTHOG_KEY && import.meta.env.VITE_POSTHOG_HOST);
  const activeShapeId = useStore((s) => s.spec.shape.id);
  const { setShape } = useStore.getState();

  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [savingKeep, setSavingKeep] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: 'info' | 'warning' } | null>(null);

  const [quota, setQuota] = useState<QuotaStatus | null>(null);
  const [current, setCurrent] = useState<{ artwork: GeneratedArtwork; shapeId: string } | null>(null);
  const [keptList, setKeptList] = useState<GeneratedArtwork[]>([]);

  useEffect(() => {
    let live = true;
    void getQuota()
      .then((q) => {
        if (live) setQuota(q);
      })
      .catch(() => {
        // Offline / backend unreachable; user will see a clear message if they try to generate.
      });
    void listKeptArtworks()
      .then((items) => {
        if (!live) return;
        for (const item of items) registerArtwork({ id: item.id, svg: item.svg, name: item.name, size: item.size, holeAnchors: item.holeAnchors });
        setKeptList(items);
      })
      .catch(() => {
        // Ignore list failures on initial load.
      });
    return () => {
      live = false;
    };
  }, []);

  const paths = useMemo(() => (current ? previewPaths(current.shapeId) : null), [current]);

  const onGenerate = async () => {
    const trimmed = prompt.trim();
    if (trimmed.length < MIN_PROMPT) {
      setMessage({ text: `Enter at least ${MIN_PROMPT} characters to describe your shape.`, tone: 'warning' });
      return;
    }
    if (generating) return;

    setGenerating(true);
    setMessage(null);
    if (posthogEnabled) posthog.capture('ai_generation_requested', { prompt_length: trimmed.length });

    try {
      const { artwork, quota: nextQuota } = await generateArtwork(trimmed);
      const shapeId = registerAndCache(artwork);
      setShape(shapeId);
      setCurrent({ artwork, shapeId });
      setQuota(nextQuota);
      if (posthogEnabled) posthog.capture('ai_generation_succeeded', { artwork_id: artwork.id });
    } catch (err) {
      if (err instanceof ApiError) {
        const isRefusal = err.status === 429 || err.code === 'generation-disabled' || err.code === 'in-flight';
        if (posthogEnabled) {
          posthog.capture(isRefusal ? 'ai_generation_refused' : 'ai_generation_failed', { reason: err.code });
        }
        if (err.code === 'generation-disabled') {
          setQuota((q) => (q ? { ...q, enabled: false } : { enabled: false, limit: 0, used: 0, remaining: 0, resetAt: '' }));
        } else if (err.code === 'user-limit') {
          setQuota((q) => (q ? { ...q, remaining: 0, used: q.limit, resetAt: err.resetAt ?? q.resetAt } : q));
        }
        setMessage({ text: err.message, tone: 'warning' });
      } else {
        if (posthogEnabled) posthog.capture('ai_generation_failed', { reason: 'network' });
        setMessage({ text: err instanceof Error ? err.message : 'Could not generate a shape right now.', tone: 'warning' });
      }
    } finally {
      setGenerating(false);
    }
  };

  const onKeep = async () => {
    if (!current || current.artwork.kept || savingKeep) return;
    setSavingKeep(true);
    setMessage(null);
    try {
      const saved = await keepGeneratedArtwork(current.artwork.id);
      setCurrent({ artwork: saved, shapeId: current.shapeId });
      setKeptList((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
      setMessage({ text: 'Saved to your AI shapes.', tone: 'info' });
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'Could not save this shape.', tone: 'warning' });
    } finally {
      setSavingKeep(false);
    }
  };

  const onSelectKept = (item: GeneratedArtwork) => {
    const shapeId = registerAndCache(item);
    setShape(shapeId);
    setCurrent({ artwork: item, shapeId });
  };

  const onRemoveKept = async (item: GeneratedArtwork) => {
    setRemovingId(item.id);
    setMessage(null);
    try {
      await unkeepGeneratedArtwork(item.id);
      setKeptList((prev) => prev.filter((x) => x.id !== item.id));
      if (current?.artwork.id === item.id) {
        setCurrent({ ...current, artwork: { ...current.artwork, kept: false } });
      }
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'Could not remove this shape.', tone: 'warning' });
    } finally {
      setRemovingId(null);
    }
  };

  const disabledBySwitch = quota !== null && !quota.enabled;

  return (
    <div className="ai-shape-panel" role="tabpanel" aria-label="AI Generated">
      <div className="field">
        <label htmlFor="ai-shape-prompt">2D SVG prompt</label>
        <textarea
          id="ai-shape-prompt"
          rows={3}
          maxLength={MAX_PROMPT}
          disabled={generating || disabledBySwitch}
          value={prompt}
          placeholder="e.g. A minimalist cat silhouette with pointed ears and a curled tail"
          onChange={(e) => {
            setPrompt(e.target.value);
            if (message) setMessage(null);
          }}
        />
        <button
          type="button"
          className="ai-generate-btn"
          disabled={generating || disabledBySwitch}
          onClick={() => void onGenerate()}
        >
          {generating ? 'Generating…' : 'Generate 2D SVG'}
        </button>

        {disabledBySwitch ? (
          <p className="hint warning" role="status">
            AI shape generation is temporarily unavailable.
          </p>
        ) : quota ? (
          <p className="hint" role="status">
            {quota.remaining > 0
              ? `${quota.remaining} of ${quota.limit} generations left today.`
              : `Today's limit of ${quota.limit} is reached (resets at ${formatReset(quota.resetAt)}).`}
          </p>
        ) : null}

        {message && (
          <p className={`hint${message.tone === 'warning' ? ' warning' : ' strong'}`} role={message.tone === 'warning' ? 'alert' : 'status'}>
            {message.text}
          </p>
        )}
      </div>

      <div className="field">
        <span className="field-label">SVG preview</span>
        <div className="ai-svg-preview" role="region" aria-label="SVG previewer">
          {paths ? (
            <svg className="ai-preview-drawn" viewBox={`0 0 ${PREVIEW_W} ${PREVIEW_H}`} aria-label={current?.artwork.name ?? 'Generated shape preview'}>
              <path className="ai-preview-plate" d={paths.plate} />
              <path className="ai-preview-art" d={paths.artwork} fillRule="evenodd" />
            </svg>
          ) : (
            <>
              <svg viewBox="0 0 48 48" aria-hidden="true">
                <rect x="6" y="6" width="36" height="36" rx="4" />
                <path d="M15 31l7-8 5 6 4-4 6 6" />
                <circle cx="18" cy="17" r="2.5" />
              </svg>
              <span>{generating ? 'Generating 2D vector shape…' : '2D SVG preview will appear here'}</span>
            </>
          )}
        </div>
      </div>

      <button
        type="button"
        className="ai-save-btn"
        disabled={!current || current.artwork.kept || savingKeep}
        onClick={() => void onKeep()}
      >
        {current?.artwork.kept ? 'Saved to AI shapes' : savingKeep ? 'Saving…' : 'Save SVG design'}
      </button>

      {keptList.length > 0 && (
        <div className="field">
          <span className="field-label">Saved AI shapes</span>
          <ul className="ai-kept-list">
            {keptList.map((item) => {
              const sid = customShapeId(item.id);
              const isSelected = activeShapeId === sid;
              return (
                <li key={item.id} className={`ai-kept-item${isSelected ? ' active' : ''}`}>
                  <button type="button" className="ai-kept-select" onClick={() => onSelectKept(item)} title={item.prompt ?? item.name}>
                    <svg viewBox="0 0 32 32" aria-hidden="true">
                      <path d={shapeIcon(sid, 32)} />
                    </svg>
                    <span>{item.name}</span>
                  </button>
                  <button
                    type="button"
                    className="ai-kept-remove"
                    disabled={removingId === item.id}
                    aria-label={`Remove ${item.name}`}
                    title="Remove from saved AI shapes"
                    onClick={() => void onRemoveKept(item)}
                  >
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
