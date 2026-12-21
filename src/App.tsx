import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { doRedo, doUndo, openNewEntry, openNewNote } from './actions.ts';
import { AccountDialog } from './components/AccountDialog.tsx';
import { CalendarDialog } from './components/CalendarDialog.tsx';
import { CalendarDrop } from './components/CalendarDrop.tsx';
import { Cat } from './components/Cat.tsx';
import { LoveHearts } from './components/LoveHearts.tsx';
import { ChangesPanel } from './components/ChangesPanel.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';
import { ConfirmDialog } from './components/ConfirmDialog.tsx';
import { ContextMenu } from './components/ContextMenu.tsx';
import { FlyingCards } from './components/FlyingCards.tsx';
import { Header } from './components/Header.tsx';
import { ProjectDialog } from './components/ProjectDialog.tsx';
import { RangeDialog } from './components/RangeDialog.tsx';
import { ShortcutsDialog } from './components/ShortcutsDialog.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { SignIn } from './components/SignIn.tsx';
import { Toasts } from './components/Toasts.tsx';
import { TrackDialog } from './components/TrackDialog.tsx';
import { isTypingTarget } from './hooks.ts';
import { hoveredDay } from './hoverDay.ts';
import { fromDayKey } from './lib/time.ts';
import { markAppShown, offerPasskey, useMe } from './store/auth.ts';
import { confirmStore } from './store/confirm.ts';
import { snapshotQuery } from './store/data.ts';
import { past } from './store/past.ts';
import { closeChanges, timeMachine, toggleChanges, useTimeMachine } from './store/timeMachine.ts';
import { goToday, openDialog, setView, step, ui, useUi } from './store/ui.ts';
import { DayView, WeekView } from './views/CalendarViews.tsx';
import { MonthView } from './views/MonthView.tsx';
import { ReportsView } from './views/ReportsView.tsx';
import { TableView } from './views/TableView.tsx';

/** The day under the pointer in a calendar view, if any (shortcuts act on it). */
const dayUnderPointer = () => {
  const day = hoveredDay();
  return day ? fromDayKey(day) : undefined;
};

/** The sign-in page until there's an account on this browser, then the app. */
export function Root() {
  const me = useMe();
  const theme = useUi((s) => s.theme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  if (me.isError) return <div className="center-msg">Couldn't reach Time: {me.error.message}</div>;
  if (!me.data) return <div className="auth" />;
  if (!me.data.account) return <SignIn me={me.data} />;
  return <App />;
}

export function App() {
  const snapshot = useQuery(snapshotQuery);
  const view = useUi((s) => s.view);
  const theme = useUi((s) => s.theme);
  const dialog = useUi((s) => s.dialog);
  const dialogKey = useUi((s) => s.dialogKey);
  const changesOpen = useTimeMachine((s) => s.open);
  const inPast = past.use((p) => p.state !== null);

  useEffect(() => {
    markAppShown();
    void offerPasskey();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'k') {
        e.preventDefault();
        ui.set((s) => ({ dialog: s.dialog?.kind === 'palette' ? null : { kind: 'palette' } }));
        return;
      }
      if (ui.get().dialog || isTypingTarget(e.target)) return;
      if (e.key === 'Escape' && timeMachine.get().open && !confirmStore.get().request) {
        closeChanges();
        return;
      }
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        doRedo();
        return;
      }
      if (mod || e.altKey) return;
      const views = {
        '1': 'month',
        '2': 'week',
        '3': 'day',
        '4': 'table',
        '5': 'reports',
      } as const;
      if (key in views) setView(views[key as keyof typeof views]);
      else if (key === 't') goToday();
      else if (key === '[' || (key === 'arrowleft' && ui.get().view !== 'table')) step(-1);
      else if (key === ']' || (key === 'arrowright' && ui.get().view !== 'table')) step(1);
      else if (key === 'c') openNewEntry(dayUnderPointer());
      else if (key === 'n') openNewNote(dayUnderPointer());
      else if (key === 'h') toggleChanges();
      else if (e.key === '?') openDialog({ kind: 'shortcuts' });
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <Sidebar />
      <main className="main">
        <Header />
        <div className={`view ${inPast ? 'past' : ''}`} data-view={view}>
          {snapshot.isError ? (
            <div className="center-msg">Couldn't load your data: {snapshot.error.message}</div>
          ) : !snapshot.isSuccess ? (
            <div className="center-msg">Loading…</div>
          ) : view === 'month' ? (
            <MonthView />
          ) : view === 'week' ? (
            <WeekView />
          ) : view === 'day' ? (
            <DayView />
          ) : view === 'table' ? (
            <TableView />
          ) : (
            <ReportsView />
          )}
        </div>
        {changesOpen && <ChangesPanel />}
      </main>
      {dialog?.kind === 'track' && (
        <TrackDialog key={dialogKey} init={dialog.init} place={dialog.place} />
      )}
      {dialog?.kind === 'project' && <ProjectDialog projectId={dialog.projectId} />}
      {dialog?.kind === 'calendar' && <CalendarDialog calendarId={dialog.calendarId} />}
      {dialog?.kind === 'period' && <RangeDialog target={dialog.target} />}
      {dialog?.kind === 'palette' && <CommandPalette />}
      {dialog?.kind === 'shortcuts' && <ShortcutsDialog />}
      {dialog?.kind === 'account' && <AccountDialog />}
      <ContextMenu />
      <ConfirmDialog />
      <FlyingCards />
      <CalendarDrop />
      <Toasts />
      {theme === 'pink' && <LoveHearts />}
      <Cat />
    </div>
  );
}
