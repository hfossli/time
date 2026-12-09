import { ChevronDown, ChevronLeft, ChevronRight, History } from 'lucide-react';
import { useState } from 'react';
import { language, t } from '../lib/i18n.ts';
import { dateFormat, dayKey, fromDayKey } from '../lib/time.ts';
import { DatePicker } from './DatePicker.tsx';
import { MonthPicker } from './MonthPicker.tsx';
import { periodTitle, weekNumber } from '../lib/period.ts';
import { toggleChanges, useTimeMachine } from '../store/timeMachine.ts';
import {
  dayPeriod,
  goToday,
  navUnit,
  openDialog,
  step,
  ui,
  useUi,
  visibleRange,
} from '../store/ui.ts';

export function rangeTitle(s: ReturnType<typeof ui.get>): { main: string; sub?: string } {
  const period = dayPeriod(s);
  if (period) return periodTitle(period, s.weekStartsOn);
  const range = visibleRange(s);
  const unit = navUnit(s);
  if (!range || !unit) return { main: t('All time') };
  const fmt = (o: Intl.DateTimeFormatOptions, d = range.from) => dateFormat(o).format(d);
  switch (unit) {
    case 'day':
      return {
        main: fmt({ weekday: 'long', day: 'numeric', month: 'long' }),
        sub: fmt({ year: 'numeric' }),
      };
    case 'week': {
      const last = new Date(range.to.getTime() - 1);
      const sameMonth = last.getMonth() === range.from.getMonth();
      // Japanese: 12月2日–8日; English: December 2–8.
      const main = sameMonth
        ? language === 'ja'
          ? `${fmt({ day: 'numeric', month: 'long' })}–${last.getDate()}日`
          : `${fmt({ month: 'long' })} ${range.from.getDate()}–${last.getDate()}`
        : `${fmt({ day: 'numeric', month: 'short' })} – ${fmt({ day: 'numeric', month: 'short' }, last)}`;
      return {
        main,
        sub: t('Week {week}, {year}', { week: weekNumber(range.from), year: last.getFullYear() }),
      };
    }
    case 'month':
      return { main: fmt({ month: 'long' }), sub: fmt({ year: 'numeric' }) };
    case 'year':
      return { main: fmt({ year: 'numeric' }) };
  }
}

export function Header() {
  const s = useUi((st) => st);
  const title = rangeTitle(s);
  const canNavigate = dayPeriod(s) !== null || navUnit(s) !== null;
  const changesOpen = useTimeMachine((m) => m.open);
  // The table and Reports pick their period in the period picker.
  const periodOf = s.view === 'table' || s.view === 'reports' ? s.view : null;
  const [picker, setPicker] = useState<HTMLElement | null>(null);

  return (
    <header className="header">
      {canNavigate && (
        <>
          <button className="btn secondary sm" onClick={goToday} title={t('Today (T)')}>
            {t('Today')}
          </button>
          <button
            className="btn icon sm"
            onClick={() => step(-1)}
            title={t('Previous ([)')}
            aria-label={t('Previous')}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="btn icon sm"
            onClick={() => step(1)}
            title={t('Next (])')}
            aria-label={t('Next')}
          >
            <ChevronRight size={16} />
          </button>
        </>
      )}
      {s.view === 'month' || s.view === 'week' || s.view === 'day' ? (
        <>
          <button
            className="header-title pick"
            data-testid="range-title"
            aria-haspopup="dialog"
            aria-expanded={picker !== null}
            title={
              s.view === 'month'
                ? t('Pick a month')
                : s.view === 'week'
                  ? t('Pick a week')
                  : t('Pick a day')
            }
            onClick={(e) => setPicker(picker ? null : e.currentTarget)}
          >
            <span className="title-text">
              {title.main}
              {title.sub && <span className="sub">{title.sub}</span>}
            </span>
            <ChevronDown size={14} className="chev" />
          </button>
          {picker && s.view === 'month' && (
            <MonthPicker
              anchor={picker}
              value={s.date}
              onSelect={(month) => ui.set({ date: month })}
              onClose={() => setPicker(null)}
            />
          )}
          {picker && s.view !== 'month' && (
            <DatePicker
              anchor={picker}
              value={dayKey(s.date)}
              mode={s.view === 'week' ? 'week' : 'day'}
              onSelect={(day) => ui.set({ date: fromDayKey(day) })}
              onClose={() => setPicker(null)}
            />
          )}
        </>
      ) : periodOf ? (
        <button
          className="header-title pick"
          data-testid="range-title"
          aria-haspopup="dialog"
          aria-expanded={s.dialog?.kind === 'period'}
          title={
            periodOf === 'table'
              ? t('Pick a period: a week, month, quarter, year, any span — or all time')
              : t('Pick a period: a week, month, quarter, year or any span')
          }
          onClick={() => openDialog({ kind: 'period', target: periodOf })}
        >
          <span className="title-text">
            {title.main}
            {title.sub && <span className="sub">{title.sub}</span>}
          </span>
          <ChevronDown size={14} className="chev" />
        </button>
      ) : (
        <h1 className="header-title" data-testid="range-title">
          {title.main}
          {title.sub && <span className="sub">{title.sub}</span>}
        </h1>
      )}
      <div className="spacer" />
      <button
        className="btn secondary sm icon changes-btn"
        aria-pressed={changesOpen}
        onClick={toggleChanges}
        title={t('Changes: scrub back through everything you’ve done (H)')}
        aria-label={t('Changes')}
      >
        <History size={15} />
      </button>
    </header>
  );
}
