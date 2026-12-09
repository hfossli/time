import { language, t } from '../lib/i18n.ts';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { weekNumber } from '../lib/period.ts';
import {
  addDays,
  addMonths,
  dateFormat,
  dayKey,
  fromDayKey,
  monthGridDays,
  startOfMonth,
  startOfWeek,
} from '../lib/time.ts';
import { useNow } from '../hooks.ts';
import { useUi } from '../store/ui.ts';
import { Popover } from './Popover.tsx';

interface Props {
  anchor: HTMLElement;
  /** Selected day, `YYYY-MM-DD`. */
  value: string;
  onSelect: (day: string) => void;
  onClose: () => void;
  /** `week`: picks whole weeks (week numbers shown, the week lights up); `day` (default): one day. */
  mode?: 'day' | 'week';
}

/**
 * A small month calendar in a popover. Arrows move, PageUp/PageDown change month, Enter picks. In week
 * mode a click picks the week it's in.
 */
export function DatePicker({ anchor, value, onSelect, onClose, mode = 'day' }: Props) {
  const weekStartsOn = useUi((s) => s.weekStartsOn);
  const weekOf = (day: string) => dayKey(startOfWeek(fromDayKey(day), weekStartsOn));
  const [hoverWeek, setHoverWeek] = useState<string | null>(null);
  const weeks = mode === 'week';
  const [focus, setFocus] = useState(value);
  const [month, setMonth] = useState(() => startOfMonth(fromDayKey(value)));
  const gridRef = useRef<HTMLDivElement>(null);
  const today = dayKey(useNow(60_000));
  const days = monthGridDays(month, weekStartsOn);

  const moveFocus = (day: string) => {
    setFocus(day);
    const d = fromDayKey(day);
    if (d.getMonth() !== month.getMonth() || d.getFullYear() !== month.getFullYear())
      setMonth(startOfMonth(d));
  };

  useLayoutEffect(() => {
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)?.focus();
  }, [focus]);

  const pick = (day: string) => {
    onSelect(day);
    onClose();
  };

  return (
    <Popover anchor={anchor} onClose={onClose} className="date-picker">
      <div className="dp-head">
        {language === 'ja' ? (
          <span className="dp-title">
            <span className="dp-year">{month.getFullYear()}年</span>{' '}
            {dateFormat({ month: 'long' }).format(month)}
          </span>
        ) : (
          <span className="dp-title">
            {dateFormat({ month: 'long' }).format(month)}{' '}
            <span className="dp-year">{month.getFullYear()}</span>
          </span>
        )}
        <button
          className="btn icon sm"
          aria-label={t('Previous month')}
          onClick={() => setMonth(addMonths(month, -1))}
        >
          <ChevronLeft size={15} />
        </button>
        <button
          className="btn icon sm"
          aria-label={t('Next month')}
          onClick={() => setMonth(addMonths(month, 1))}
        >
          <ChevronRight size={15} />
        </button>
      </div>
      <div className={`dp-weekdays ${weeks ? 'weeks' : ''}`}>
        {weeks && <span className="dp-wk">{t('Wk')}</span>}
        {days.slice(0, 7).map((d) => (
          <span key={d.getDay()}>{dateFormat({ weekday: 'narrow' }).format(d)}</span>
        ))}
      </div>
      <div
        className={`dp-grid ${weeks ? 'weeks' : ''}`}
        ref={gridRef}
        role="grid"
        onMouseLeave={() => setHoverWeek(null)}
        onKeyDown={(e) => {
          const steps: Record<string, number> = {
            ArrowLeft: -1,
            ArrowRight: 1,
            ArrowUp: -7,
            ArrowDown: 7,
          };
          if (steps[e.key]) moveFocus(dayKey(addDays(fromDayKey(focus), steps[e.key])));
          else if (e.key === 'PageUp' || e.key === 'PageDown')
            moveFocus(dayKey(addMonths(fromDayKey(focus), e.key === 'PageUp' ? -1 : 1)));
          else if (e.key === 'Home' || e.key === 't') moveFocus(today);
          else if (e.key === 'Enter' || e.key === ' ') pick(focus);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {days.map((d, i) => {
          const key = dayKey(d);
          const week = weekOf(key);
          const selected = weeks ? week === weekOf(value) : key === value;
          return [
            weeks && i % 7 === 0 && (
              <span key={`wk-${key}`} className="dp-wk" aria-hidden>
                {weekNumber(startOfWeek(d, weekStartsOn))}
              </span>
            ),
            <button
              key={key}
              data-day={key}
              role="gridcell"
              aria-selected={selected}
              tabIndex={key === focus ? 0 : -1}
              className={`dp-day ${d.getMonth() !== month.getMonth() ? 'outside' : ''} ${key === today ? 'today' : ''} ${selected ? 'selected' : ''} ${weeks && week === hoverWeek ? 'in-week' : ''} ${weeks ? 'week-day' : ''}`}
              onMouseEnter={() => weeks && setHoverWeek(week)}
              onClick={() => pick(key)}
            >
              {d.getDate()}
            </button>,
          ];
        })}
      </div>
      <div className="dp-foot">
        <button className="btn sm" onClick={() => pick(today)}>
          {t('Today')}
        </button>
      </div>
    </Popover>
  );
}
