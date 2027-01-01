import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { track } from '../analytics';
import type { ArtworkStyle, GeneratedArtwork, PhotoResult } from '../backend/client';
import { formatDate } from '../i18n/format';
import { presetName, styleName } from '../i18n/text';
import { askToSignIn, isSignedIn, useAccount } from '../state/account';
import { useCatalogue } from '../state/catalogue';
import { change, chooseVersion, draw, MAX_PROMPT, MAX_TAGS, newDrawing, openThread, readPhoto, refreshCreator, removeThread, setBrief, shapeOf, toggleKept, useCreator, type Suggestion } from '../state/creator';
import { openInWorkshop } from '../state/opening';
import { drawingShape, drawingSpec, INK, type DrawingId } from '../state/showcase';
import { Bubbles, Segmented, Switch } from './controls';
import { Icon } from './Icon';
import { DesignPicture } from './TagPicture';

/** The drawing on a tag, in 3D. Fetched when it is asked for, and three.js with it. */
const DrawingOnTag = lazy(() => import('./DrawingOnTag'));

const LINES: ArtworkStyle[] = ['bold', 'line', 'detailed'];
const RESULTS = [
  { id: 'portrait', sketch: 'dog', hint: 'ai.photo.portraitHint' },
  { id: 'silhouette', sketch: 'dogSolid', hint: 'ai.photo.silhouetteHint' },
] as const satisfies readonly { id: PhotoResult; sketch: DrawingId; hint: string }[];

const EXAMPLES = [
  { id: 'fox', drawing: 'fox', tags: ['geometric'], lines: 'detailed', room: false },
  { id: 'mushroom', drawing: 'mushroom', tags: ['cute', 'kawaii'], lines: 'line', room: false },
  { id: 'rocket', drawing: 'rocketNamed', tags: ['cartoon'], lines: 'line', room: true },
  { id: 'bear', drawing: 'bear', tags: ['cute'], lines: 'bold', room: false },
] as const satisfies readonly { id: string; drawing: DrawingId; tags: string[]; lines: ArtworkStyle; room: boolean }[];

const Drawing = ({ shapeId, label }: { shapeId: string; label?: string }) => <DesignPicture design={{ spec: drawingSpec(shapeId), colours: INK }} label={label} />;
const Sketch = ({ id }: { id: DrawingId }) => <Drawing shapeId={drawingShape(id)} />;

function Allowance() {
  const { t } = useTranslation();
  const quota = useCreator((s) => s.quota);
  const signedIn = useAccount(isSignedIn);
  if (!quota) return null;
  if (!quota.enabled) {
    return (
      <p className="hint warning" role="status">
        {t('ai.unavailable')}
      </p>
    );
  }
  const none = quota.remaining === 0 && quota.changes.remaining === 0;
  return (
    <p className={none ? 'hint warning' : 'hint'} role="status">
      {none
        ? t('ai.usedUp', { time: formatDate(quota.resetAt, { hour: '2-digit', minute: '2-digit' }) })
        : t('ai.left', { drawings: quota.remaining, drawingLimit: quota.limit, changes: quota.changes.remaining, changeLimit: quota.changes.limit })}{' '}
      {!signedIn && (
        <button type="button" className="text-button" onClick={() => askToSignIn()}>
          {t('ai.signInForMore')}
        </button>
      )}
    </p>
  );
}

function PhotoField() {
  const { t } = useTranslation();
  const { photo, result } = useCreator((s) => s.brief);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [failed, setFailed] = useState(false);
  const take = async (file: File | undefined) => {
    if (!file) return;
    const small = await readPhoto(file);
    setFailed(small === null);
    if (small) setBrief({ photo: small });
  };
  return (
    <>
      <div className="field">
        <span className="field-label">{t('ai.photo.label')}</span>
        <div
          className={['drop', over ? 'over' : '', photo ? 'has' : ''].filter(Boolean).join(' ')}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void take(e.dataTransfer.files[0]);
          }}
        >
          {photo ? <img className="ph-no-capture" src={photo} alt={t('ai.photo.alt')} /> : <Icon name="image" />}
          <button type="button" className="ghost" onClick={() => input.current?.click()}>
            {photo ? t('ai.photo.again') : t('ai.photo.choose')}
          </button>
          <input
            ref={input}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Cleared so that choosing the same file again is still a change.
              e.target.value = '';
              void take(file);
            }}
          />
        </div>
        {failed && (
          <p className="hint warning" role="alert">
            {t('ai.photo.failed')}
          </p>
        )}
        <p className="hint">{t('ai.photo.hint')}</p>
      </div>
      <div className="field">
        <span className="field-label">{t('ai.photo.into')}</span>
        <div className="results" role="radiogroup" aria-label={t('ai.photo.into')}>
          {RESULTS.map(({ id, sketch, hint }) => (
            <button key={id} type="button" role="radio" aria-checked={result === id} className={result === id ? 'active' : ''} onClick={() => setBrief({ result: id })}>
              <Sketch id={sketch} />
              <strong>{t(`ai.photo.${id}`)}</strong>
              <span>{t(hint)}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

function BriefForm() {
  const { t } = useTranslation();
  const brief = useCreator((s) => s.brief);
  const quota = useCreator((s) => s.quota);
  const error = useCreator((s) => s.error);
  const busy = useCreator((s) => s.asking !== null);
  const presets = useCatalogue((s) => s.presets);
  const styles = useCatalogue((s) => s.styles);
  const photos = quota?.photos === true;
  const photo = brief.mode === 'photo' && photos;
  const outline = photo && brief.result === 'silhouette';
  const closed = quota !== null && (!quota.enabled || quota.remaining === 0);

  const surprise = () => {
    const { id, tags, lines, room } = EXAMPLES[Math.floor(Math.random() * EXAMPLES.length)];
    setBrief({ prompt: t(`ai.examples.${id}`), tags: tags.filter((slug) => styles.some((s) => s.slug === slug)), lines, room });
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy && !closed) draw();
  };

  return (
    <form className="brief" onSubmit={onSubmit}>
      {photos && (
        <Segmented
          bare
          label={t('ai.modes.label')}
          value={brief.mode}
          options={[
            { value: 'text', label: t('ai.modes.text') },
            { value: 'photo', label: t('ai.modes.photo') },
          ]}
          onChange={(mode) => setBrief({ mode })}
        />
      )}
      {photo ? (
        <>
          <PhotoField />
          <div className="field">
            <label htmlFor="photo-note">{t('ai.photo.note')}</label>
            <input id="photo-note" type="text" value={brief.prompt} maxLength={MAX_PROMPT} placeholder={t('ai.photo.notePlaceholder')} onChange={(e) => setBrief({ prompt: e.target.value })} />
          </div>
        </>
      ) : (
        <>
          <div className="field">
            <div className="field-head">
              <label htmlFor="prompt">{t('ai.promptLabel')}</label>
              <button type="button" className="text-button" onClick={surprise}>
                {t('ai.surprise')}
              </button>
            </div>
            <textarea id="prompt" rows={3} value={brief.prompt} maxLength={MAX_PROMPT} placeholder={t('ai.promptPlaceholder')} onChange={(e) => setBrief({ prompt: e.target.value })} />
          </div>
          {styles.length > 0 && (
            <div className="field">
              <div className="field-head">
                <span className="field-label">{t('styles.label')}</span>
                <span className="hint">{t('styles.upTo', { count: MAX_TAGS })}</span>
              </div>
              <Bubbles label={t('styles.label')} options={styles.map((s) => ({ value: s.slug, label: styleName(t, s) }))} picked={brief.tags} max={MAX_TAGS} onChange={(tags) => setBrief({ tags })} />
            </div>
          )}
        </>
      )}
      {!outline && (
        <Segmented<ArtworkStyle>
          label={t('ai.lines')}
          value={brief.lines}
          options={LINES.map((value) => ({ value, label: t(`ai.styles.${value}`) }))}
          onChange={(lines) => setBrief({ lines })}
          hint={brief.lines === 'detailed' ? t('ai.detailedHint') : undefined}
        />
      )}
      <Switch label={t('ai.textRoom')} checked={brief.room} onChange={(room) => setBrief({ room })} />
      <div className="field">
        <label htmlFor="made-for">{t('presets.label')}</label>
        <select id="made-for" value={brief.preset ?? ''} onChange={(e) => setBrief({ preset: e.target.value || null })}>
          <option value="">{t('presets.none')}</option>
          {presets.map((p) => (
            <option key={p.slug} value={p.slug}>
              {presetName(t, p)}
            </option>
          ))}
        </select>
        <p className="hint">{t('ai.presetHint')}</p>
      </div>
      <div className="brief-go">
        {error && (
          <p className="hint warning" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy || closed}>
          <span className="primary-label">
            <Icon name="sparkle" />
            {t('ai.draw')}
          </span>
        </button>
        <Allowance />
      </div>
    </form>
  );
}

/** What can be asked with one click. Anything about room for a name also says so to the server, which checks for it. */
function suggestions(version: GeneratedArtwork): { key: Suggestion; textRoom?: boolean }[] {
  return [{ key: 'simpler' }, { key: 'detail' }, { key: 'thicker' }, { key: 'rounder' }, version.textRoom ? { key: 'noRoom', textRoom: false } : { key: 'room', textRoom: true }];
}

function Conversation() {
  const { t } = useTranslation();
  const { versions, current, photo, asking, error, quota } = useCreator();
  const styles = useCatalogue((s) => s.styles);
  const [request, setRequest] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const base = versions.find((v) => v.id === current);
  const numberOf = (id: string | null) => versions.findIndex((v) => v.id === id) + 1;
  const canAsk = !asking && base !== undefined && (quota === null || (quota.enabled && quota.changes.remaining > 0));
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [versions.length, asking, error]);

  const said = (key: string, text: string, notes: string[], picture?: string | null) => (
    <div key={key} className="said">
      {picture && <img className="ph-no-capture" src={picture} alt={t('ai.photo.alt')} />}
      {text && <p>{text}</p>}
      {notes.length > 0 && <p className="said-notes">{notes.join(' · ')}</p>}
    </div>
  );
  /** A change that did not start from the version before it says which it did start from. */
  const branch = (from: string | null, before: number) => {
    const number = numberOf(from);
    return number > 0 && number !== before ? [t('ai.changing', { number })] : [];
  };
  const firstNotes = (first: GeneratedArtwork) => [
    ...first.tags.flatMap((slug) => styles.find((s) => s.slug === slug) ?? []).map((s) => styleName(t, s)),
    ...(first.style ? [t(`ai.styles.${first.style}`)] : []),
    ...(first.textRoom ? [t('ai.textRoom')] : []),
  ];

  return (
    <div className="talk">
      <div className="talk-top">
        <button type="button" className="ghost" disabled={asking !== null} onClick={newDrawing}>
          <Icon name="back" />
          {t('ai.newDrawing')}
        </button>
      </div>
      <div className="talk-log" role="log" aria-label={t('ai.conversation')}>
        {versions.map((v, i) => (
          <div key={v.id} className="turn">
            {said(v.id, v.prompt ?? (i === 0 && !photo ? t('ai.modes.photo') : ''), i === 0 ? firstNotes(v) : branch(v.parentId, i), i === 0 ? photo : null)}
            <div className="answer">
              <p>{i === 0 ? t('ai.firstReply') : t('ai.changedReply', { number: i + 1 })}</p>
              <button type="button" className={v.id === current ? 'version active' : 'version'} aria-pressed={v.id === current} onClick={() => chooseVersion(v.id)}>
                <Drawing shapeId={shapeOf(v)} />
                <span>{t('ai.version', { number: i + 1 })}</span>
              </button>
            </div>
          </div>
        ))}
        {asking && (
          <div className="turn">
            {said('asking', asking.text, asking.from ? branch(asking.from, versions.length) : [], asking.from ? null : photo)}
            <p className="answer hint" role="status">
              {t('ai.drawing')}
            </p>
          </div>
        )}
        {error && (
          <p className="answer hint warning" role="alert">
            {error}
          </p>
        )}
        <div ref={end} />
      </div>
      {versions.length > 0 && (
        <form
          className="talk-box"
          onSubmit={(e) => {
            e.preventDefault();
            if (!canAsk || !request.trim()) return;
            change(request);
            setRequest('');
          }}
        >
          {canAsk && (
            <div className="bubbles" role="group" aria-label={t('ai.suggestions')}>
              {suggestions(base).map(({ key, textRoom }) => (
                <button key={key} type="button" className="bubble" onClick={() => change(t(`ai.suggest.${key}`), { textRoom, suggestion: key })}>
                  {t(`ai.suggest.${key}`)}
                </button>
              ))}
            </div>
          )}
          {canAsk && base !== versions.at(-1) && <p className="hint">{t('ai.fromVersion', { number: numberOf(current) })}</p>}
          <div className="talk-input">
            <input type="text" aria-label={t('ai.ask')} placeholder={t('ai.ask')} value={request} maxLength={MAX_PROMPT} disabled={!canAsk} onChange={(e) => setRequest(e.target.value)} />
            <button type="submit" className="send" aria-label={t('ai.send')} disabled={!canAsk || !request.trim()}>
              <Icon name="send" />
            </button>
          </div>
          <Allowance />
        </form>
      )}
    </div>
  );
}

/** What there is to see before anything is drawn: examples to start from, and drawings from before. */
function Ideas() {
  const { t } = useTranslation();
  const { brief, drawings, quota } = useCreator();
  const styles = useCatalogue((s) => s.styles);
  const photo = brief.mode === 'photo' && quota?.photos === true;
  // The latest version stands for each conversation.
  const recent = drawings.filter((d, i) => drawings.findIndex((x) => x.threadId === d.threadId) === i).slice(0, 12);
  return (
    <div className="ideas">
      <section>
        <h2>{t(photo ? 'ai.photoIdea' : 'ai.ideas')}</h2>
        {photo ? (
          <div className="ideas-photo">
            {brief.photo && <img className="ph-no-capture" src={brief.photo} alt="" />}
            {brief.photo && <Icon name="arrow" />}
            <DesignPicture design={{ spec: drawingSpec(drawingShape(brief.result === 'silhouette' ? 'dogSolid' : 'dog')), colours: { plate: '#f5cf66', text: '#2a1a12' } }} />
          </div>
        ) : (
          <ul className="ideas-list">
            {EXAMPLES.map(({ id, drawing, tags, lines, room }) => (
              <li key={id}>
                <button type="button" onClick={() => setBrief({ mode: 'text', prompt: t(`ai.examples.${id}`), tags: tags.filter((slug) => styles.some((s) => s.slug === slug)), lines, room })}>
                  <Sketch id={drawing} />
                  <span>{t(`ai.examples.${id}`)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {recent.length > 0 && (
        <section>
          <h2>{t('ai.recent')}</h2>
          <ul className="recent">
            {recent.map((d) => (
              <li key={d.threadId}>
                <button type="button" className="recent-open" title={d.name} onClick={() => openThread(d.threadId)}>
                  <Drawing shapeId={shapeOf(d)} />
                  <span>{d.name}</span>
                </button>
                <button type="button" className="recent-delete" aria-label={t('common.deleteNamed', { name: d.name })} title={t('common.deleteNamed', { name: d.name })} onClick={() => void removeThread(d.threadId)}>
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Drawing a shape with AI: a form to begin with, then a conversation beside the drawing it is about. */
export default function CreatePage() {
  const { t } = useTranslation();
  const { versions, current, asking, brief } = useCreator();
  const userId = useAccount((s) => s.user?.id);
  const [view, setView] = useState<'drawing' | 'tag'>('drawing');
  const talking = versions.length > 0 || asking !== null;
  const version = versions.find((v) => v.id === current);

  // Whoever is signed in has drawings and an allowance of their own.
  useEffect(refreshCreator, [userId]);

  return (
    <main className={talking ? 'studio talking' : 'studio'}>
      <section className="studio-side" data-replay="show" aria-label={t('nav.create')}>
        <h1 className="sr-only">{t('nav.create')}</h1>
        {talking ? <Conversation /> : <BriefForm />}
      </section>
      <section className="studio-stage" aria-label={t('ai.yourDrawing')}>
        {!talking ? (
          <Ideas />
        ) : (
          <>
            <div className="viewer">
              {version && view === 'tag' ? (
                <Suspense fallback={null}>
                  <DrawingOnTag shapeId={shapeOf(version)} room={version.textRoom === true} preset={brief.preset} />
                </Suspense>
              ) : (
                <div className={asking ? 'sheet busy' : 'sheet'}>{version && <Drawing shapeId={shapeOf(version)} label={version.name} />}</div>
              )}
              {version && (
                <div className="stage-view">
                  <Segmented<'drawing' | 'tag'>
                    bare
                    label={t('ai.showAs')}
                    value={view}
                    options={[
                      { value: 'drawing', label: t('ai.asDrawing') },
                      { value: 'tag', label: t('ai.onTag') },
                    ]}
                    onChange={setView}
                  />
                </div>
              )}
            </div>
            {version && (
              <div className="stage-bar">
                <div className="strip" role="group" aria-label={t('ai.versions')}>
                  {versions.map((v, i) => (
                    <button key={v.id} type="button" className={v.id === current ? 'active' : ''} aria-pressed={v.id === current} aria-label={t('ai.version', { number: i + 1 })} onClick={() => chooseVersion(v.id)}>
                      <Drawing shapeId={shapeOf(v)} />
                      <span>{i + 1}</span>
                    </button>
                  ))}
                </div>
                <div className="stage-actions">
                  <button type="button" className="ghost" aria-pressed={version.kept} onClick={() => void toggleKept(version)}>
                    {version.kept ? t('ai.saved') : t('ai.save')}
                  </button>
                  <button
                    type="button"
                    className="primary"
                    disabled={asking !== null}
                    onClick={() => {
                      track('ai_shape_opened', { has_preset: brief.preset !== null });
                      openInWorkshop({ kind: 'shape', shapeId: shapeOf(version), room: version.textRoom === true, preset: brief.preset });
                    }}
                  >
                    {t('home.open')}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}
