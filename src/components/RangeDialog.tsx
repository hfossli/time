import { CalendarRange, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNow } from '../hooks.ts';
import { type DayRange, periodTitle, pickerYears } from '../lib/period.ts';
import { useData } from '../store/data.ts';
import { closeDialog, setReportRange, setTableRange, tableDays, ui, useUi } from '../store/ui.ts';
import { Modal } from './Modal.tsx';
import { PeriodPicker, useFilteredByDay, usePickerTimeline } from './PeriodPicker.tsx';

const TEXT = {
  table: { label: 'Period for the table', apply: 'Show in table' },
  reports: { label: 'Period for the report', apply: 'Show report' },
};

/**
 * The period of the table or the report, opened from the title: the period picker in a dialog. Pick
 * a week, month, quarter, year or any span (click, Shift+click, drag); "Show …" applies it. The table
 * can also show "All time".
 */
export function RangeDialog({ target }: { target: 'table' | 'reports' }) {
  const weekStartsOn = useUi((s) => s.weekStartsOn);
  const projects = useData((s) => s.projects);
  const byDay = useFilteredByDay();
  const now = useNow();
  const allTime = useUi((s) => target === 'table' && s.tableRange === null);
  const [draft, setDraft] = useState<DayRange>(() =>
    target === 'table' ? tableDays(ui.get()) : ui.get().reportRange,
  );
  const text = TEXT[target];
  // The timeline: from the first year with time to next year, and the draft's years.
  const firstDay = useMemo(() => [...byDay.keys()].sort()[0], [byDay]);
  const { first, last } = pickerYears(firstDay, draft, new Date(now));
  const years = usePickerTimeline(byDay, projects, first, last, weekStartsOn, now);
  const title = periodTitle(draft, weekStartsOn);

  const apply = (range: DayRange | null) => {
    if (target === 'table') setTableRange(range);
    else if (range) setReportRange(range);
    closeDialog();
  };

  return (
    <Modal onClose={closeDialog} wide label={text.label}>
      <div className="dialog-head">
        <span className="crumb">
          <CalendarRange size={12} />
          {text.label}
        </span>
        <span className="spacer" />
        <button className="btn icon sm" onClick={closeDialog} aria-label="Close">
          <X size={15} />
        </button>
      </div>
      <div className="dialog-body range-dialog">
        <PeriodPicker
          range={draft}
          onChange={setDraft}
          weekStartsOn={weekStartsOn}
          years={years}
          now={now}
        />
      </div>
      <div className="dialog-foot">
        <span className="range-summary" data-testid="range-summary">
          <b>{title.main}</b>
          {title.sub && <span>{title.sub}</span>}
        </span>
        <span className="spacer" />
        {target === 'table' && (
          <button
            className="btn"
            aria-pressed={allTime}
            onClick={() => apply(null)}
            title="Every entry, from the first to the last"
          >
            All time
          </button>
        )}
        <button className="btn" onClick={closeDialog}>
          Cancel
        </button>
        <button className="btn primary" onClick={() => apply(draft)} autoFocus>
          {text.apply}
        </button>
      </div>
    </Modal>
  );
}
