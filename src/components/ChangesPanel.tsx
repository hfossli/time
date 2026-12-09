import {
  ChevronLeft,
  ChevronRight,
  History,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { HistoryEvent } from '../../shared/types.ts';
import { useNow } from '../hooks.ts';
import { countEvent, describeEvent, eventTone } from '../lib/history.ts';
import { t } from '../lib/i18n.ts';
import { dateFormat, dayKey } from '../lib/time.ts';
import {
  backToNow,
  closeChanges,
  formatWhen,
  moveTo,
  pause,
  restoreVersion,
  stepBy,
  togglePlay,
  useTimeMachine,
} from '../store/timeMachine.ts';
import { popIn } from '../views/changeAnimations.ts';

/** More events than this are drawn as buckets on the scrub bar. */
const MAX_TICKS = 480;

const dayLabel = (at: number, today: Date) => {
  const key = dayKey(new Date(at));
  if (key === dayKey(today)) return t('Today');
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (key === dayKey(yesterday)) return t('Yesterday');
  return dateFormat({
    day: 'numeric',
    month: 'short',
    ...(new Date(at).getFullYear() !== today.getFullYear() && { year: 'numeric' }),
  }).format(at);
};

const titleOf = (e: HistoryEvent) => e.label || describeEvent(e);

/** Ticks for the scrub bar: one per event (or per bucket of events), tall where much changed. */
function ticksOf(events: HistoryEvent[]) {
  const size = Math.ceil(events.length / MAX_TICKS);
  const ticks: { at: number; index: number; tone: string; height: number }[] = [];
  for (let i = 0; i < events.length; i += size) {
    const last = Math.min(events.length, i + size) - 1;
    const bucket = events.slice(i, last + 1);
    const records = bucket.reduce((n, e) => n + e.records.length, 0);
    const tones = new Set(bucket.map(eventTone));
    ticks.push({
      at: ((last + 1) / events.length) * 100,
      index: last,
      tone: tones.size === 1 ? [...tones][0] : 'edit',
      height: Math.min(100, 34 + Math.log2(records) * 13),
    });
  }
  return ticks;
}

/** Day labels under the bar where a new day starts, skipping ones that would overlap. */
function daysOf(events: HistoryEvent[], today: Date) {
  const labels: { at: number; text: string }[] = [];
  let lastDay = '';
  events.forEach((e, i) => {
    const day = dayKey(new Date(e.at));
    if (day === lastDay) return;
    lastDay = day;
    const at = (i / events.length) * 100;
    if (labels.length && at - labels.at(-1)!.at < 11) return;
    labels.push({ at, text: dayLabel(e.at, today) });
  });
  return labels;
}

/**
 * The Changes panel: a scrub bar over every change in the order it was made. Scrubbing shows the data
 * as it was in every view, with entries popping in and out; play runs through it; restore goes back.
 */
export function ChangesPanel() {
  const tm = useTimeMachine((s) => s);
  const trackRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const { events, position } = tm;
  const total = events.length;

  // Pop what appeared and pulse what changed, once the views have rendered the new data.
  useLayoutEffect(() => {
    if (tm.moved) popIn(tm.moved);
  }, [tm.moved]);

  const ready = tm.status === 'ready';
  useEffect(() => {
    if (ready) sliderRef.current?.focus({ preventScroll: true });
  }, [ready]);

  const ticks = useMemo(() => ticksOf(events), [events]);
  const now = useNow(60_000);
  const days = useMemo(() => daysOf(events, new Date(now)), [events, now]);

  const positionAt = (clientX: number) => {
    const rect = trackRef.current!.getBoundingClientRect();
    return Math.round(((clientX - rect.left) / rect.width) * total);
  };

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !total) return;
    e.preventDefault();
    sliderRef.current?.focus({ preventScroll: true });
    pause();
    setDragging(true);
    trackRef.current!.setPointerCapture(e.pointerId);
    moveTo(positionAt(e.clientX));
  };
  const onMove = (e: React.PointerEvent) => {
    if (!total) return;
    const p = Math.max(0, Math.min(total, positionAt(e.clientX)));
    setHover(p);
    if (dragging) moveTo(p);
  };
  const onUp = () => setDragging(false);

  const onKey = (e: React.KeyboardEvent) => {
    const keys: Record<string, () => void> = {
      ArrowLeft: () => stepBy(-1),
      ArrowDown: () => stepBy(-1),
      ArrowRight: () => stepBy(1),
      ArrowUp: () => stepBy(1),
      PageDown: () => stepBy(-10),
      PageUp: () => stepBy(10),
      Home: () => stepBy(-total),
      End: backToNow,
      ' ': togglePlay,
      Enter: togglePlay,
    };
    const run = keys[e.key];
    if (!run || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    run();
  };

  const current = position > 0 ? events[position - 1] : null;
  const atNow = position === total;
  const counts = current ? countEvent(current) : null;
  const shown = hover !== null && hover > 0 ? events[hover - 1] : null;

  let title: string;
  let detail = '';
  if (tm.status === 'loading') title = t('Loading changes…');
  else if (tm.status === 'error')
    title = t("Couldn't load changes: {error}", { error: String(tm.error) });
  else if (total === 0) {
    title = t('No changes yet');
    detail = t('Everything you add, edit or delete is recorded here.');
  } else if (!current) {
    title = t('Before the first change');
    detail =
      total === 1
        ? t('{count} change to play', { count: total })
        : t('{count} changes to play', { count: total });
  } else {
    title = atNow ? t('Now · {change}', { change: titleOf(current) }) : titleOf(current);
    detail = current.label ? describeEvent(current) : '';
  }

  return (
    <section
      className={`changes ${atNow ? 'at-now' : 'in-past'}`}
      aria-label={t('Changes')}
      data-testid="changes-panel"
    >
      <div className="changes-head">
        <span className="changes-badge">
          <History size={13} />
          {t('Changes')}
        </span>
        <div className="changes-what" aria-live="polite">
          <span className="changes-title" data-testid="changes-title">
            {title}
          </span>
          {detail && <span className="changes-detail">{detail}</span>}
          {counts && (
            <span className="changes-counts" aria-hidden>
              {counts.entry.added + counts.note.added > 0 && (
                <span className="add">+{counts.entry.added + counts.note.added}</span>
              )}
              {counts.entry.changed + counts.note.changed > 0 && (
                <span className="edit">~{counts.entry.changed + counts.note.changed}</span>
              )}
              {counts.entry.removed + counts.note.removed > 0 && (
                <span className="delete">−{counts.entry.removed + counts.note.removed}</span>
              )}
            </span>
          )}
          {current?.reconstructed && (
            <span
              className="changes-rebuilt"
              title={t(
                'Recorded before the change log was kept: these are shown as they are now, at the time they were created.',
              )}
            >
              {t('From before the log')}
            </span>
          )}
        </div>
        <span className="spacer" />
        {current && <span className="changes-when num">{formatWhen(current.at)}</span>}
        <span className="changes-count num" data-testid="changes-position">
          {position} / {total}
        </span>
        <button
          className="btn icon sm"
          onClick={closeChanges}
          aria-label={t('Close changes')}
          title={t('Close (Esc)')}
        >
          <X size={14} />
        </button>
      </div>

      <div
        ref={sliderRef}
        className={`changes-track ${dragging ? 'dragging' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label={t('Changes over time')}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={position}
        aria-valuetext={current ? `${titleOf(current)}, ${formatWhen(current.at)}` : title}
        data-testid="changes-scrubber"
        onKeyDown={onKey}
      >
        <div
          ref={trackRef}
          className="changes-bar"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onPointerLeave={() => setHover(null)}
        >
          <div
            className="changes-fill"
            style={{ width: `${total ? (position / total) * 100 : 100}%` }}
          />
          {ticks.map((tick) => (
            <span
              key={tick.index}
              className={`changes-tick ${tick.tone} ${tick.index < position ? 'done' : ''}`}
              style={{ left: `${tick.at}%`, height: `${tick.height}%` }}
            />
          ))}
          <span
            className="changes-thumb"
            style={{ left: `${total ? (position / total) * 100 : 100}%` }}
          />
          {shown && !dragging && (
            <span className="changes-hover" style={{ left: `${(hover! / total) * 100}%` }}>
              <b>{titleOf(shown)}</b>
              <span>{formatWhen(shown.at)}</span>
            </span>
          )}
        </div>
        <div className="changes-days" aria-hidden>
          {days.map((d) => (
            <span key={`${d.at}-${d.text}`} style={{ left: `${d.at}%` }}>
              {d.text}
            </span>
          ))}
        </div>
      </div>

      <div className="changes-foot">
        <div className="changes-transport">
          <button
            className="btn icon sm"
            onClick={() => stepBy(-total)}
            disabled={!ready || position === 0}
            aria-label={t('To the first change')}
            title={t('To the first change (Home)')}
          >
            <SkipBack size={14} />
          </button>
          <button
            className="btn icon sm"
            onClick={() => stepBy(-1)}
            disabled={!ready || position === 0}
            aria-label={t('Previous change')}
            title={t('Previous change (←)')}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="btn icon play"
            onClick={togglePlay}
            disabled={!ready || total === 0}
            aria-label={tm.playing ? t('Pause') : t('Play changes')}
            title={tm.playing ? t('Pause (Space)') : t('Play the changes in order (Space)')}
          >
            {tm.playing ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button
            className="btn icon sm"
            onClick={() => stepBy(1)}
            disabled={!ready || atNow}
            aria-label={t('Next change')}
            title={t('Next change (→)')}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <span className="changes-hint">
          {atNow
            ? t('Drag back to see earlier versions')
            : t('Viewing an earlier version · editing is paused')}
        </span>
        <span className="spacer" />
        {!atNow && position > 0 && (
          <button className="btn secondary sm" onClick={() => void restoreVersion()}>
            <RotateCcw size={13} />
            {t('Restore this version')}
          </button>
        )}
        <button
          className="btn secondary sm"
          onClick={backToNow}
          disabled={!ready || atNow}
          title={t('Back to now (End)')}
        >
          {t('Now')}
          <SkipForward size={13} />
        </button>
      </div>
    </section>
  );
}
