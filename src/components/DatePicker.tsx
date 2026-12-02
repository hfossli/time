import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  addDays,
  addMonths,
  dayKey,
  fromDayKey,
  monthGridDays,
  startOfMonth,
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
}

/** A small month calendar in a popover. Arrows move, PageUp/PageDown change month, Enter picks. */
export function DatePicker({ anchor, value, onSelect, onClose }: Props) {
  const weekStartsOn = useUi((s) => s.weekStartsOn);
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
        <span className="dp-title">
          {month.toLocaleDateString(undefined, { month: 'long' })}{' '}
          <span className="dp-year">{month.getFullYear()}</span>
        </span>
        <button
          className="btn icon sm"
          aria-label="Previous month"
          onClick={() => setMonth(addMonths(month, -1))}
        >
          <ChevronLeft size={15} />
        </button>
        <button
          className="btn icon sm"
          aria-label="Next month"
          onClick={() => setMonth(addMonths(month, 1))}
        >
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="dp-weekdays">
        {days.slice(0, 7).map((d) => (
          <span key={d.getDay()}>{d.toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
        ))}
      </div>
      <div
        className="dp-grid"
        ref={gridRef}
        role="grid"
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
        {days.map((d) => {
          const key = dayKey(d);
          return (
            <button
              key={key}
              data-day={key}
              role="gridcell"
              aria-selected={key === value}
              tabIndex={key === focus ? 0 : -1}
              className={`dp-day ${d.getMonth() !== month.getMonth() ? 'outside' : ''} ${key === today ? 'today' : ''} ${key === value ? 'selected' : ''}`}
              onClick={() => pick(key)}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
      <div className="dp-foot">
        <button className="btn sm" onClick={() => pick(today)}>
          Today
        </button>
      </div>
    </Popover>
  );
}
