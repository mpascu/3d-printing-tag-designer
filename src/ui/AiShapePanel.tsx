import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { secondsSince, track } from '../analytics';
import {
  ApiError,
  deleteGeneratedArtwork,
  generateArtwork,
  getQuota,
  keepGeneratedArtwork,
  listGeneratedArtworks,
  unkeepGeneratedArtwork,
  type ArtworkStyle,
  type GeneratedArtwork,
  type QuotaStatus,
} from '../backend/client';
import { formatDate } from '../i18n/format';
import { forgetArtwork, keepArtwork as keepArtworkLocally } from '../shapes/custom';
import {
  artworkOf,
  customShapeId,
  registerArtwork,
  shapeIcon,
  unregisterArtwork,
} from '../shapes/registry';
import { useStore } from '../state/store';
import { Segmented, Switch } from './controls';

const MIN_PROMPT = 3;
const MAX_PROMPT = 300;

const STYLES: ArtworkStyle[] = ['bold', 'line', 'detailed'];

function toRecord(item: GeneratedArtwork) {
  return { id: item.id, svg: item.svg, name: item.name, size: item.size, holeAnchors: item.holeAnchors };
}

/** Registers a generated shape according to its saved status: only saved shapes appear in "My shapes". */
function syncArtwork(item: GeneratedArtwork): string {
  const record = toRecord(item);
  if (item.kept) {
    const shapeId = registerArtwork(record, { listed: true });
    const kept = artworkOf(shapeId) ?? record;
    const currentShapeId = useStore.getState().spec.shape.id;
    const pinned = currentShapeId.startsWith('art:') ? currentShapeId.slice(4) : null;
    for (const dropped of keepArtworkLocally(kept, pinned)) unregisterArtwork(customShapeId(dropped));
    return shapeId;
  }
  forgetArtwork(item.id);
  return registerArtwork(record, { listed: false });
}

function formatReset(iso: string): string {
  try {
    return formatDate(iso, { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });
  } catch {
    return '00:00 UTC';
  }
}

/**
 * Connected-mode AI shape generator panel. Loaded lazily inside `ShapePanel`
 * only when `VITE_API_URL` is configured, so static builds never download it.
 */
export default function AiShapePanel() {
  const { t } = useTranslation();
  const activeShapeId = useStore((s) => s.spec.shape.id);
  const { setShape, setText, setBatch } = useStore.getState();

  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState<ArtworkStyle>('line');
  const [textRoom, setTextRoom] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [savingKeep, setSavingKeep] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: 'info' | 'warning' } | null>(null);

  const [quota, setQuota] = useState<QuotaStatus | null>(null);
  const [current, setCurrent] = useState<{ artwork: GeneratedArtwork; shapeId: string } | null>(null);
  const [historyList, setHistoryList] = useState<GeneratedArtwork[]>([]);

  useEffect(() => {
    let live = true;
    void getQuota()
      .then((q) => {
        if (live) setQuota(q);
      })
      .catch(() => {
        // Offline / backend unreachable; user will see a clear message if they try to generate.
      });
    void listGeneratedArtworks()
      .then((items) => {
        if (!live) return;
        for (const item of items) syncArtwork(item);
        setHistoryList(items);
        const selected = useStore.getState().spec.shape.id;
        const active = items.find((item) => customShapeId(item.id) === selected);
        if (active) setCurrent((prev) => prev ?? { artwork: active, shapeId: selected });
      })
      .catch(() => {
        // Ignore list failures on initial load.
      });
    return () => {
      live = false;
    };
  }, []);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const rawSvg = current?.artwork.svg ?? null;

  useEffect(() => {
    if (!rawSvg) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(new Blob([rawSvg], { type: 'image/svg+xml' }));
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [rawSvg]);

  const onGenerate = async () => {
    const trimmed = prompt.trim();
    if (trimmed.length < MIN_PROMPT) {
      setMessage({ text: t('ai.promptTooShort', { count: MIN_PROMPT }), tone: 'warning' });
      return;
    }
    if (generating) return;

    setGenerating(true);
    setMessage(null);
    const request = { style, text_room: textRoom };
    const startedAt = Date.now();
    track('ai_generation_requested', { ...request, prompt_length: trimmed.length });

    try {
      const { artwork, quota: nextQuota } = await generateArtwork(trimmed, { style, textRoom });
      const shapeId = syncArtwork(artwork);
      setShape(shapeId);
      // A shape drawn without room for text is shown without any.
      if (!textRoom) {
        setBatch({ enabled: false });
        setText({ content: '' });
      }
      setCurrent({ artwork, shapeId });
      setHistoryList((prev) => [artwork, ...prev.filter((item) => item.id !== artwork.id)]);
      setQuota(nextQuota);
      track('ai_generation_succeeded', { ...request, artwork_id: artwork.id, seconds: secondsSince(startedAt) });
    } catch (err) {
      if (err instanceof ApiError) {
        const isRefusal = err.status === 429 || err.code === 'generation-disabled' || err.code === 'in-flight';
        track(isRefusal ? 'ai_generation_refused' : 'ai_generation_failed', { ...request, reason: err.code, seconds: secondsSince(startedAt) });
        if (err.code === 'generation-disabled') {
          setQuota((q) => (q ? { ...q, enabled: false } : { enabled: false, limit: 0, used: 0, remaining: 0, resetAt: '' }));
        } else if (err.code === 'user-limit') {
          setQuota((q) => (q ? { ...q, remaining: 0, used: q.limit, resetAt: err.resetAt ?? q.resetAt } : q));
        }
        // The line under the button already says the generator is off, or that today's limit is reached: once is enough.
        const alreadyShown = err.code === 'generation-disabled' || (err.code === 'user-limit' && quota !== null);
        if (!alreadyShown) setMessage({ text: err.message, tone: 'warning' });
      } else {
        track('ai_generation_failed', { ...request, reason: 'network', seconds: secondsSince(startedAt) });
        setMessage({ text: err instanceof Error ? err.message : t('ai.generateFailed'), tone: 'warning' });
      }
    } finally {
      setGenerating(false);
    }
  };

  const onToggleKeep = async () => {
    if (!current || savingKeep) return;
    setSavingKeep(true);
    setMessage(null);
    try {
      if (current.artwork.kept) {
        const removed = await unkeepGeneratedArtwork(current.artwork.id);
        const shapeId = syncArtwork(removed);
        setCurrent({ artwork: removed, shapeId });
        setHistoryList((prev) => prev.map((item) => (item.id === removed.id ? removed : item)));
        setMessage({ text: t('ai.removed'), tone: 'info' });
        track('ai_shape_unkept');
      } else {
        const saved = await keepGeneratedArtwork(current.artwork.id);
        const shapeId = syncArtwork(saved);
        setCurrent({ artwork: saved, shapeId });
        setHistoryList((prev) => prev.map((item) => (item.id === saved.id ? saved : item)));
        setMessage({ text: t('ai.saved'), tone: 'info' });
        track('ai_shape_kept');
      }
    } catch (err) {
      setMessage({
        text: err instanceof Error ? err.message : current.artwork.kept ? t('ai.removeFailed') : t('ai.saveFailed'),
        tone: 'warning',
      });
    } finally {
      setSavingKeep(false);
    }
  };

  const onSelectHistory = (item: GeneratedArtwork) => {
    const shapeId = syncArtwork(item);
    setShape(shapeId);
    setCurrent({ artwork: item, shapeId });
    track('shape_selected', { shape_id: shapeId, shape_category: 'custom', source: 'ai_history' });
    if (message) setMessage(null);
  };

  const onRemoveHistory = async (item: GeneratedArtwork) => {
    setRemovingId(item.id);
    setMessage(null);
    try {
      await deleteGeneratedArtwork(item.id);
      track('ai_shape_deleted');
      setHistoryList((prev) => prev.filter((x) => x.id !== item.id));
      if (current?.artwork.id === item.id) {
        setCurrent(null);
      }
      const sid = customShapeId(item.id);
      if (!item.kept && useStore.getState().spec.shape.id !== sid) {
        unregisterArtwork(sid);
      }
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : t('ai.deleteFailed'), tone: 'warning' });
    } finally {
      setRemovingId(null);
    }
  };

  const disabledBySwitch = quota !== null && !quota.enabled;

  return (
    <div className="ai-shape-panel" role="tabpanel" aria-label={t('shape.categories.ai')}>
      <div className="field">
        <label htmlFor="ai-shape-prompt">{t('ai.promptLabel')}</label>
        <textarea
          id="ai-shape-prompt"
          rows={3}
          maxLength={MAX_PROMPT}
          disabled={generating || disabledBySwitch}
          value={prompt}
          placeholder={t('ai.promptPlaceholder')}
          onChange={(e) => {
            setPrompt(e.target.value);
            if (message) setMessage(null);
          }}
        />
      </div>

      <Segmented<ArtworkStyle>
        label={t('ai.style')}
        value={style}
        options={STYLES.map((value) => ({ value, label: t(`ai.styles.${value}`) }))}
        onChange={setStyle}
        disabled={generating || disabledBySwitch}
      />
      <Switch label={t('ai.textRoom')} checked={textRoom} onChange={setTextRoom} disabled={generating || disabledBySwitch} />

      <div className="field">
        <button
          type="button"
          className={`primary ai-generate-btn${generating ? ' is-loading' : ''}`}
          disabled={generating || disabledBySwitch}
          aria-busy={generating}
          onClick={() => void onGenerate()}
        >
          <span className="primary-label">
            {generating ? (
              <span className="ai-spinner" aria-hidden="true" />
            ) : (
              <svg className="ai-generate-icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M6.5 1.5l1.3 3.7 3.7 1.3-3.7 1.3-1.3 3.7-1.3-3.7L1.5 6.5l3.7-1.3ZM12.5 9l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7Z" />
              </svg>
            )}
            {generating ? t('ai.generating') : t('ai.generate')}
          </span>
        </button>

        {generating && (
          <p className="hint" role="status">
            {t('ai.slow')}
          </p>
        )}

        {disabledBySwitch ? (
          <p className="hint warning" role="status">
            {t('ai.unavailable')}
          </p>
        ) : quota ? (
          <p className={quota.remaining > 0 ? 'hint' : 'hint warning'} role="status">
            {quota.remaining > 0
              ? t('ai.quotaLeft', { count: quota.remaining, limit: quota.limit })
              : t('ai.quotaReached', { limit: quota.limit, time: formatReset(quota.resetAt) })}
          </p>
        ) : null}

        {message && (
          <p className={`hint${message.tone === 'warning' ? ' warning' : ' strong'}`} role={message.tone === 'warning' ? 'alert' : 'status'}>
            {message.text}
          </p>
        )}
      </div>

      <div className="field">
        <span className="field-label">{t('ai.previewLabel')}</span>
        <div className="ai-svg-preview" role="region" aria-label={t('ai.previewRegion')}>
          {previewUrl ? (
            <img className="ai-preview-drawn" src={previewUrl} alt={current?.artwork.name ?? t('ai.previewAlt')} />
          ) : (
            <>
              <svg viewBox="0 0 48 48" aria-hidden="true">
                <rect x="6" y="6" width="36" height="36" rx="4" />
                <path d="M15 31l7-8 5 6 4-4 6 6" />
                <circle cx="18" cy="17" r="2.5" />
              </svg>
              <span>{generating ? t('ai.previewGenerating') : t('ai.previewEmpty')}</span>
            </>
          )}
        </div>
      </div>

      <button
        type="button"
        className="ghost ai-save-btn"
        disabled={!current || savingKeep}
        onClick={() => void onToggleKeep()}
      >
        {savingKeep
          ? current?.artwork.kept
            ? t('ai.removing')
            : t('ai.saving')
          : current?.artwork.kept
            ? t('ai.removeFromMine')
            : t('ai.saveShape')}
      </button>

      {historyList.length > 0 && (
        <div className="field">
          <span className="field-label">{t('ai.history')}</span>
          <ul className="ai-kept-list">
            {historyList.map((item) => {
              const sid = customShapeId(item.id);
              const isSelected = activeShapeId === sid;
              return (
                <li key={item.id} className={`ai-kept-item${isSelected ? ' active' : ''}`}>
                  <button type="button" className="ai-kept-select" onClick={() => onSelectHistory(item)} title={item.prompt ?? item.name}>
                    <svg viewBox="0 0 32 32" aria-hidden="true">
                      <path d={shapeIcon(sid, 32)} />
                    </svg>
                    <span>{item.name}</span>
                  </button>
                  {item.kept && <span className="ai-saved-badge">{t('ai.savedBadge')}</span>}
                  <button
                    type="button"
                    className="ai-kept-remove"
                    disabled={removingId === item.id}
                    aria-label={t('common.deleteNamed', { name: item.name })}
                    title={t('ai.deleteFromHistory')}
                    onClick={() => void onRemoveHistory(item)}
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      <path d="M4 4l8 8M12 4l-8 8" />
                    </svg>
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
