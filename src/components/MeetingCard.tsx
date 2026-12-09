import { locale, t } from '../lib/i18n.ts';
import { ArrowRight, Check, Clock, MapPin, Plus, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CalendarEvent } from '../../shared/types.ts';
import { actOnMeeting, trackEvent } from '../actions.ts';
import type { CalendarStatus } from '../lib/calendar.ts';
import { formatDuration, formatTime, fromDayKey } from '../lib/time.ts';

const dayTitle = new Intl.DateTimeFormat(locale, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

const STATUS: Record<CalendarStatus, string> = {
  tracked: t('Tracked — your entries cover it'),
  untracked: t('Not tracked yet'),
  upcoming: t('Coming up'),
  free: t('Nothing to track'),
};

export interface MeetingCardProps {
  event: CalendarEvent;
  status: CalendarStatus;
  calendarName: string;
  color: string;
  /** The meeting on screen: the card goes beside it. */
  anchor: HTMLElement;
  /** Opened by a click or tap (stays until closed), not just hovered. */
  pinned: boolean;
  onClose: () => void;
  /** The pointer moved onto / off the card (a hovered card stays while you read it). */
  onHover: (inside: boolean) => void;
}

/**
 * A calendar meeting in full — title, time, place, calendar, whether it's tracked — beside it on
 * screen, with Track when it isn't. Shown on hover, kept open by a click or tap.
 */
export function MeetingCard(p: MeetingCardProps) {
  const { event, status } = p;
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // Beside the meeting (right, or left when there's no room), level with its top.
  useLayoutEffect(() => {
    const a = p.anchor.getBoundingClientRect();
    const el = ref.current!;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const right = a.right + 8 + w < innerWidth - 8;
    setPos({
      left: right ? a.right + 8 : Math.max(8, a.left - 8 - w),
      top: Math.max(8, Math.min(a.top, innerHeight - h - 8)),
    });
  }, [p.anchor]);

  const { onClose, pinned } = p;
  useLayoutEffect(() => {
    if (!pinned) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !p.anchor.contains(target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onClose();
      p.anchor.focus({ preventScroll: true });
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [pinned, onClose, p.anchor]);

  const when = event.allDay
    ? event.firstDay === event.lastDay
      ? t('{day} · all day', { day: dayTitle.format(fromDayKey(event.firstDay!)) })
      : `${dayTitle.format(fromDayKey(event.firstDay!))} – ${dayTitle.format(fromDayKey(event.lastDay!))}`
    : `${dayTitle.format(event.start!)} · ${formatTime(event.start!)} – ${formatTime(event.end!)} · ${formatDuration(event.end! - event.start!)}`;
  const trackable = !event.allDay && (status === 'untracked' || status === 'upcoming');

  return createPortal(
    <div
      ref={ref}
      className={`meeting-card ${pinned ? 'pinned' : ''}`}
      role="dialog"
      aria-label={event.title || t('Busy')}
      data-testid="meeting-card"
      style={
        { left: pos?.left ?? -9999, top: pos?.top ?? 0, '--c': p.color } as React.CSSProperties
      }
      onPointerEnter={() => p.onHover(true)}
      onPointerLeave={() => p.onHover(false)}
    >
      <div className="mc-head">
        <span className="mc-calendar">
          <i />
          {p.calendarName}
        </span>
        {pinned && (
          <button className="btn icon sm" aria-label={t('Close')} onClick={onClose}>
            <X size={14} />
          </button>
        )}
      </div>
      <div className="mc-title">{event.title || t('Busy')}</div>
      <div className="mc-line">
        <Clock size={13} />
        {when}
      </div>
      {event.location && (
        <div className="mc-line">
          <MapPin size={13} />
          {event.location}
        </div>
      )}
      <div className={`mc-status ${status}`}>
        {status === 'tracked' && <Check size={13} strokeWidth={2.5} />}
        {event.allDay ? t('All day — nothing to track') : STATUS[status]}
      </div>
      {trackable && (
        <button
          className="btn primary sm mc-track"
          onClick={() => {
            onClose();
            trackEvent(event);
          }}
        >
          <Plus size={13} />
          {t('Track this meeting')}
        </button>
      )}
      {status === 'tracked' && !event.allDay && (
        <button
          className="btn sm mc-track"
          onClick={() => {
            onClose();
            actOnMeeting(event, status);
          }}
        >
          {t('Open entry')}
          <ArrowRight size={13} />
        </button>
      )}
      {!pinned && (trackable || status === 'tracked') && !event.allDay && (
        <div className="mc-hint">
          {trackable
            ? t('Click the meeting to track it')
            : t('Click the meeting to open its entry')}
        </div>
      )}
    </div>,
    document.body,
  );
}
