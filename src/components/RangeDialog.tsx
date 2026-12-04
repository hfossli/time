import { CalendarRange, X } from 'lucide-react';
import { useState } from 'react';
import { useNow } from '../hooks.ts';
import { type DayRange, periodTitle } from '../lib/period.ts';
import { fromDayKey } from '../lib/time.ts';
import { useData } from '../store/data.ts';
import { closeDialog, setTableRange, tableDays, ui, useUi } from '../store/ui.ts';
import { Modal } from './Modal.tsx';
import { PeriodPicker, useFilteredByDay, usePickerTimeline } from './PeriodPicker.tsx';

/**
 * The table's period, opened from its title: the Reports period picker in a dialog. Pick a week,
 * month, quarter, year or any span (click, Shift+click, drag); "Show in table" applies it. "All time"
 * shows every entry.
 */
export function RangeDialog() {
  const weekStartsOn = useUi((s) => s.weekStartsOn);
  const projects = useData((s) => s.projects);
  const byDay = useFilteredByDay();
  const now = useNow();
  const allTime = useUi((s) => s.tableRange === null);
  const [draft, setDraft] = useState<DayRange>(() => tableDays(ui.get()));
  // The picker shows the draft's year until you browse to another one.
  const draftYear = fromDayKey(draft.from).getFullYear();
  const [shown, setShown] = useState({ year: draftYear, for: draft.from });
  if (shown.for !== draft.from) setShown({ year: draftYear, for: draft.from });
  const timeline = usePickerTimeline(byDay, projects, shown.year, weekStartsOn, now);
  const title = periodTitle(draft, weekStartsOn);

  const apply = (range: DayRange | null) => {
    setTableRange(range);
    closeDialog();
  };

  return (
    <Modal onClose={closeDialog} wide label="Period for the table">
      <div className="dialog-head">
        <span className="crumb">
          <CalendarRange size={12} />
          Period for the table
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
          year={shown.year}
          onYear={(year) => setShown({ year, for: draft.from })}
          months={timeline.months}
          weeks={timeline.weeks}
          now={now}
        />
      </div>
      <div className="dialog-foot">
        <span className="range-summary" data-testid="range-summary">
          <b>{title.main}</b>
          {title.sub && <span>{title.sub}</span>}
        </span>
        <span className="spacer" />
        <button
          className="btn"
          aria-pressed={allTime}
          onClick={() => apply(null)}
          title="Every entry, from the first to the last"
        >
          All time
        </button>
        <button className="btn" onClick={closeDialog}>
          Cancel
        </button>
        <button className="btn primary" onClick={() => apply(draft)} autoFocus>
          Show in table
        </button>
      </div>
    </Modal>
  );
}
