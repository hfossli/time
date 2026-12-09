import { locale, t } from '../lib/i18n.ts';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useNow } from '../hooks.ts';
import { Popover } from './Popover.tsx';

interface Props {
  anchor: HTMLElement;
  /** Any day of the month shown. */
  value: Date;
  /** The first day of the month picked. */
  onSelect: (month: Date) => void;
  onClose: () => void;
}

const monthName = new Intl.DateTimeFormat(locale, { month: 'short' });
const yearName = new Intl.DateTimeFormat(locale, { year: 'numeric' });
/** Months are numbered from year 0, so moving by arrow keys can cross years. */
const index = (d: Date) => d.getFullYear() * 12 + d.getMonth();
const ofIndex = (i: number) => new Date(Math.floor(i / 12), i % 12, 1);
const key = (i: number) => {
  const d = ofIndex(i);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** A year of months in a popover. ‹ › change the year; arrows move, Enter picks. */
export function MonthPicker({ anchor, value, onSelect, onClose }: Props) {
  const selected = index(value);
  const current = index(new Date(useNow(60_000)));
  const [focus, setFocus] = useState(selected);
  const year = Math.floor(focus / 12);
  const gridRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-month="${key(focus)}"]`)?.focus();
  }, [focus]);

  const pick = (i: number) => {
    onSelect(ofIndex(i));
    onClose();
  };

  return (
    <Popover anchor={anchor} onClose={onClose} className="date-picker month-picker">
      <div className="dp-head">
        <span className="dp-title" data-testid="month-picker-year">
          {yearName.format(new Date(year, 0, 1))}
        </span>
        <button
          className="btn icon sm"
          aria-label={t('Previous year')}
          onClick={() => setFocus(focus - 12)}
        >
          <ChevronLeft size={15} />
        </button>
        <button
          className="btn icon sm"
          aria-label={t('Next year')}
          onClick={() => setFocus(focus + 12)}
        >
          <ChevronRight size={15} />
        </button>
      </div>
      <div
        className="mp-grid"
        ref={gridRef}
        role="grid"
        onKeyDown={(e) => {
          const steps: Record<string, number> = {
            ArrowLeft: -1,
            ArrowRight: 1,
            ArrowUp: -3,
            ArrowDown: 3,
            PageUp: -12,
            PageDown: 12,
          };
          if (steps[e.key]) setFocus(focus + steps[e.key]);
          else if (e.key === 'Home' || e.key === 't') setFocus(current);
          else if (e.key === 'Enter' || e.key === ' ') pick(focus);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {Array.from({ length: 12 }, (_, m) => {
          const i = year * 12 + m;
          return (
            <button
              key={i}
              data-month={key(i)}
              role="gridcell"
              aria-selected={i === selected}
              tabIndex={i === focus ? 0 : -1}
              className={`mp-month ${i === selected ? 'selected' : ''} ${i === current ? 'today' : ''}`}
              onClick={() => pick(i)}
            >
              {monthName.format(ofIndex(i))}
            </button>
          );
        })}
      </div>
      <div className="dp-foot">
        <button className="btn sm" onClick={() => pick(current)}>
          {t('This month')}
        </button>
      </div>
    </Popover>
  );
}
