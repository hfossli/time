import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Download,
  Timer as TimerIcon,
} from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { AccumulationChart } from '../components/AccumulationChart.tsx';
import { ColumnsMenu } from '../components/ColumnsMenu.tsx';
import { HoursChart } from '../components/HoursChart.tsx';
import { useFilteredByDay } from '../components/PeriodPicker.tsx';
import { copyGrid, downloadCsv } from '../exportGrid.ts';
import { useNow } from '../hooks.ts';
import { formatHours, formatMoney } from '../lib/money.ts';
import {
  monthRange,
  periodKind,
  periodLabel,
  periodsIn,
  periodTitle,
  weekRange,
} from '../lib/period.ts';
import {
  entriesIn,
  type Money,
  periodReports,
  rangeReport,
  type Report,
  type ReportColumnKey,
  type ReportLine,
  REPORT_TABLE_COLUMNS,
  reportGrid,
  withoutColumns,
} from '../lib/report.ts';
import { fromDayKey } from '../lib/time.ts';
import { useData } from '../store/data.ts';
import { toast } from '../store/toasts.ts';
import {
  openDialog,
  setReportColumn,
  setReportRange,
  showAllProjects,
  ui,
  useUi,
} from '../store/ui.ts';

const money = (amounts: Money[]) =>
  amounts.length ? amounts.map((a) => formatMoney(a.amount, a.currency)).join(' + ') : '—';
const hours = (ms: number) => `${formatHours(ms)} h`;
const lineKey = (l: ReportLine) => l.projectId ?? '';
/** The breakdown table has no Rate column. */
const BREAKDOWN_COLUMNS = REPORT_TABLE_COLUMNS.filter((c) => c.key !== 'rate');
type Shown = (key: ReportColumnKey) => boolean;

/**
 * Billing report for a period — a month by default, since clients are billed per calendar month, or
 * any week, quarter, year or span picked in the period picker (from the title). Totals, a chart of the hours by day,
 * week or month, a breakdown by month or week, and the time by project and task with billable
 * amounts from the projects' hourly rates.
 */
export function ReportsView() {
  const range = useUi((s) => s.reportRange);
  const weekStartsOn = useUi((s) => s.weekStartsOn);
  const hidden = useUi((s) => s.hiddenProjects);
  const hiddenColumns = useUi((s) => s.reportHidden);
  const shown: Shown = (key) => !hiddenColumns.includes(key);
  const columnsMenu = (columns: typeof REPORT_TABLE_COLUMNS) => (
    <ColumnsMenu
      columns={columns}
      hidden={hiddenColumns.filter((k) => columns.some((c) => c.key === k))}
      onSet={setReportColumn}
      onShowAll={() => ui.set({ reportHidden: [] })}
    />
  );
  const projects = useData((s) => s.projects);
  const now = useNow();

  const byDay = useFilteredByDay();
  const report = useMemo(
    () => rangeReport(entriesIn(byDay, range), projects, range, now),
    [byDay, projects, range, now],
  );

  // Breakdown by month or week, when the period has more than one.
  const kind = periodKind(range, weekStartsOn);
  const units = (['month', 'week'] as const).filter(
    (u) => periodsIn(range, u, weekStartsOn).length > 1,
  );
  const [unitChoice, setUnitChoice] = useState<'month' | 'week'>('month');
  const unit = units.includes(unitChoice) ? unitChoice : units[0];
  const breakdown = useMemo(() => {
    if (!unit) return [];
    const periods = periodsIn(range, unit, weekStartsOn);
    return periodReports(byDay, projects, periods, now);
  }, [byDay, projects, range, unit, weekStartsOn, now]);

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggle = (key: string) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  /** Breakdown rows expanded into their projects (by unit and first day). */
  const [openRows, setOpenRows] = useState<Set<string>>(new Set());
  const toggleRow = (key: string) =>
    setOpenRows((s) => {
      const next = new Set(s);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  /** Makes a month or week of the breakdown the report period. */
  const openPeriod = (r: Report) => {
    const from = fromDayKey(r.range.from);
    setReportRange(
      unit === 'month'
        ? monthRange(from.getFullYear(), from.getMonth())
        : weekRange(from, weekStartsOn),
    );
  };
  const allExpanded =
    report.lines.length > 0 && report.lines.every((l) => expanded.has(lineKey(l)));

  const t = periodTitle(range, weekStartsOn);
  const title = kind === 'custom' ? t.main : [t.main, t.sub].filter(Boolean).join(' ');
  const sheet = () => withoutColumns(reportGrid(byDay, projects, range, now), hiddenColumns);
  const copy = async () => {
    await copyGrid(sheet());
    toast(`Copied the ${title} report — paste into Excel or Google Sheets`);
  };
  const filename =
    kind === 'month' ? `report-${range.from.slice(0, 7)}` : `report-${range.from}_${range.to}`;

  return (
    <div className="rv" data-testid="reports">
      <div className="rv-inner">
        <section className="rv-cards" aria-label={`${title} totals`}>
          <Stat label="Hours" value={hours(report.ms)} sub={entriesLabel(report)} />
          <Stat
            label="Billable"
            value={hours(report.billableMs)}
            sub={report.ms ? `${Math.round((report.billableMs / report.ms) * 100)}% of hours` : ' '}
          />
          <Stat
            label="Amount"
            value={money(report.amounts)}
            sub={report.unrated.length ? 'Some billable time has no rate' : 'Billable hours × rate'}
            accent
            testId="report-amount"
          />
          <Stat label="Not billable" value={hours(report.ms - report.billableMs)} sub=" " />
        </section>

        <Notices report={report} hiddenNames={hiddenNames(hidden, projects)} />

        <HoursChart
          byDay={byDay}
          projects={projects}
          range={range}
          weekStartsOn={weekStartsOn}
          now={now}
          onPick={(r, chartUnit) => {
            const from = fromDayKey(r.from);
            if (chartUnit === 'day') ui.set({ view: 'day', date: from });
            else
              setReportRange(
                chartUnit === 'month'
                  ? monthRange(from.getFullYear(), from.getMonth())
                  : weekRange(from, weekStartsOn),
              );
          }}
        />

        <AccumulationChart byDay={byDay} range={range} weekStartsOn={weekStartsOn} now={now} />

        {unit && (
          <section className="rv-section" data-testid="report-breakdown">
            <div className="rv-toolbar">
              <h2>By {unit}</h2>
              <span className="spacer" />
              {units.length > 1 && (
                <div className="seg" role="group" aria-label="Break down by">
                  {units.map((u) => (
                    <button key={u} aria-pressed={u === unit} onClick={() => setUnitChoice(u)}>
                      {u === 'month' ? 'Months' : 'Weeks'}
                    </button>
                  ))}
                </div>
              )}
              {columnsMenu(BREAKDOWN_COLUMNS)}
            </div>
            <table className="rv-table">
              <thead>
                <tr>
                  <th>{unit === 'month' ? 'Month' : 'Week'}</th>
                  {shown('hours') && <th className="num">Hours</th>}
                  {shown('billable') && <th className="num">Billable</th>}
                  {shown('amount') && <th className="num">Amount</th>}
                </tr>
              </thead>
              <tbody>
                {breakdown.map((r) => {
                  const key = `${unit}:${r.range.from}`;
                  const open = openRows.has(key);
                  const label = periodLabel(r.range, unit, weekStartsOn);
                  return (
                    <Fragment key={key}>
                      <tr
                        className={`rv-line rv-period ${open ? 'open' : ''}`}
                        aria-expanded={open}
                        onClick={() => toggleRow(key)}
                      >
                        <td>
                          <span className="rv-name">
                            <ChevronRight size={14} className="chev" />
                            {label}
                            {r.lines.length > 0 && (
                              <span className="count">
                                {r.lines.length === 1 ? '1 project' : `${r.lines.length} projects`}
                              </span>
                            )}
                            <button
                              className="rv-open"
                              title={`Make ${label} the report period`}
                              onClick={(e) => {
                                e.stopPropagation();
                                openPeriod(r);
                              }}
                            >
                              Open {unit}
                              <ArrowRight size={12} />
                            </button>
                          </span>
                        </td>
                        {shown('hours') && <td className="num">{formatHours(r.ms)}</td>}
                        {shown('billable') && <td className="num">{formatHours(r.billableMs)}</td>}
                        {shown('amount') && <td className="num strong">{money(r.amounts)}</td>}
                      </tr>
                      {open &&
                        (r.lines.length === 0 ? (
                          <tr className="rv-task">
                            <td
                              colSpan={1 + BREAKDOWN_COLUMNS.filter((c) => shown(c.key)).length}
                              className="muted"
                            >
                              No time tracked
                            </td>
                          </tr>
                        ) : (
                          r.lines.map((line) => (
                            <tr
                              key={lineKey(line)}
                              className="rv-task"
                              data-period-project={line.projectId ?? ''}
                            >
                              <td>
                                <span className="rv-sub-name">
                                  <span
                                    className="dot"
                                    style={{ background: line.color ?? 'var(--text-4)' }}
                                  />
                                  <span className={line.projectId ? '' : 'muted'}>{line.name}</span>
                                </span>
                              </td>
                              {shown('hours') && <td className="num">{formatHours(line.ms)}</td>}
                              {shown('billable') && (
                                <td className="num">{formatHours(line.billableMs)}</td>
                              )}
                              {shown('amount') && (
                                <td className="num">
                                  {line.amount === null || !line.currency
                                    ? '—'
                                    : formatMoney(line.amount, line.currency)}
                                </td>
                              )}
                            </tr>
                          ))
                        ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}

        <section className="rv-section" data-testid="report-projects">
          <div className="rv-toolbar">
            <h2>By project</h2>
            <span className="spacer" />
            <button
              className="btn sm"
              disabled={report.lines.length === 0}
              onClick={() =>
                setExpanded(allExpanded ? new Set() : new Set(report.lines.map(lineKey)))
              }
            >
              {allExpanded ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}
              {allExpanded ? 'Collapse' : 'Show tasks'}
            </button>
            {columnsMenu(REPORT_TABLE_COLUMNS)}
            <button className="btn sm" disabled={report.lines.length === 0} onClick={copy}>
              <Copy size={14} /> Copy
            </button>
            <button
              className="btn sm"
              disabled={report.lines.length === 0}
              onClick={() => downloadCsv(sheet(), `${filename}.csv`)}
            >
              <Download size={14} /> CSV
            </button>
          </div>

          {report.lines.length === 0 ? (
            <div className="rv-empty">No time tracked in {title}.</div>
          ) : (
            <table className="rv-table" data-testid="report-table">
              <thead>
                <tr>
                  <th>Project</th>
                  {shown('hours') && <th className="num">Hours</th>}
                  {shown('billable') && <th className="num">Billable</th>}
                  {shown('rate') && <th className="num">Rate</th>}
                  {shown('amount') && <th className="num">Amount</th>}
                </tr>
              </thead>
              <tbody>
                {report.lines.map((line) => {
                  const key = lineKey(line);
                  const open = expanded.has(key);
                  return (
                    <ProjectRows
                      key={key}
                      line={line}
                      open={open}
                      shown={shown}
                      onToggle={() => toggle(key)}
                    />
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  {shown('hours') && <td className="num">{formatHours(report.ms)}</td>}
                  {shown('billable') && <td className="num">{formatHours(report.billableMs)}</td>}
                  {shown('rate') && <td />}
                  {shown('amount') && (
                    <td className="num" data-testid="report-total">
                      {money(report.amounts)}
                    </td>
                  )}
                </tr>
              </tfoot>
            </table>
          )}
        </section>
      </div>
    </div>
  );
}

function entriesLabel(report: Report) {
  const n = report.lines.reduce((sum, l) => sum + l.entries, 0);
  return n === 1 ? '1 entry' : `${n} entries`;
}

/** Names of the projects switched off in the sidebar (left out of the report). */
function hiddenNames(hidden: string[], projects: Map<string, { name: string }>): string[] {
  return hidden
    .map((key) => (key === '' ? 'No project' : projects.get(key)?.name))
    .filter((name): name is string => name !== undefined);
}

function Stat({
  label,
  value,
  sub,
  accent,
  testId,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: boolean;
  testId?: string;
}) {
  return (
    <div className={`rv-card ${accent ? 'accent' : ''}`}>
      <span className="label">{label}</span>
      <span className="value" data-testid={testId}>
        {value}
      </span>
      <span className="sub">{sub}</span>
    </div>
  );
}

function Notices({ report, hiddenNames: names }: { report: Report; hiddenNames: string[] }) {
  const items: React.ReactNode[] = [];
  for (const line of report.unrated)
    items.push(
      line.projectId ? (
        <span key={`rate-${line.projectId}`}>
          <AlertTriangle size={13} /> {hours(line.billableMs)} billable on <b>{line.name}</b>, which
          has no hourly rate — not in the amount.
          <button
            className="link"
            onClick={() => openDialog({ kind: 'project', projectId: line.projectId })}
          >
            Set rate
          </button>
        </span>
      ) : (
        <span key="rate-none">
          <AlertTriangle size={13} /> {hours(line.billableMs)} billable without a project — not in
          the amount.
        </span>
      ),
    );
  if (report.missingDurations)
    items.push(
      <span key="missing">
        <AlertTriangle size={13} />
        {report.missingDurations === 1
          ? '1 entry has no duration yet.'
          : `${report.missingDurations} entries have no duration yet.`}
      </span>,
    );
  if (report.running)
    items.push(
      <span key="running">
        <TimerIcon size={13} /> A timer is running — counted up to now.
      </span>,
    );
  if (names.length > 0)
    items.push(
      <span key="filter">
        Leaving out <b>{names.join(', ')}</b> (switched off in the sidebar).
        <button className="link" onClick={showAllProjects}>
          Show all projects
        </button>
      </span>,
    );
  if (items.length === 0) return null;
  return (
    <div className="rv-notices" data-testid="report-notices">
      {items}
    </div>
  );
}

function ProjectRows({
  line,
  open,
  shown,
  onToggle,
}: {
  line: ReportLine;
  open: boolean;
  shown: Shown;
  onToggle: () => void;
}) {
  const rate = line.rate;
  const priced = (amount: number | null) =>
    amount === null || !line.currency ? '—' : formatMoney(amount, line.currency);
  return (
    <>
      <tr
        className={`rv-line ${open ? 'open' : ''}`}
        data-project={line.projectId ?? ''}
        onClick={onToggle}
        aria-expanded={open}
      >
        <td>
          <span className="rv-name">
            <ChevronRight size={14} className="chev" />
            <span className="dot" style={{ background: line.color ?? 'var(--text-4)' }} />
            <span className={line.projectId ? '' : 'muted'}>{line.name}</span>
            <span className="count">
              {line.tasks.length === 1 ? '1 task' : `${line.tasks.length} tasks`}
            </span>
          </span>
        </td>
        {shown('hours') && <td className="num">{formatHours(line.ms)}</td>}
        {shown('billable') && <td className="num">{formatHours(line.billableMs)}</td>}
        {shown('rate') && (
          <td className="num">
            {line.projectId === null ? (
              <span className="muted">—</span>
            ) : (
              <button
                className={`rate-btn ${rate === null ? (line.billableMs ? 'missing' : 'none') : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  openDialog({ kind: 'project', projectId: line.projectId });
                }}
                title="Edit hourly rate"
              >
                {rate === null ? 'Set rate' : `${formatMoney(rate, line.currency ?? 'NOK')}/h`}
              </button>
            )}
          </td>
        )}
        {shown('amount') && <td className="num strong">{priced(line.amount)}</td>}
      </tr>
      {open &&
        line.tasks.map((task) => (
          <tr key={task.description.toLowerCase()} className="rv-task">
            <td>
              <span className={task.description ? '' : 'muted'}>
                {task.description || 'No description'}
              </span>
              {task.entries > 1 && <span className="count">×{task.entries}</span>}
            </td>
            {shown('hours') && <td className="num">{formatHours(task.ms)}</td>}
            {shown('billable') && <td className="num">{formatHours(task.billableMs)}</td>}
            {shown('rate') && <td />}
            {shown('amount') && <td className="num">{priced(task.amount)}</td>}
          </tr>
        ))}
    </>
  );
}
