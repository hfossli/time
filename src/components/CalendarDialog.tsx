import { CalendarDays, Check, FileUp, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { PROJECT_COLORS } from '../../shared/types.ts';
import { useNow } from '../hooks.ts';
import {
  importCalendarFiles,
  refreshCalendarFeeds,
  saveCalendar,
  subscribeCalendar,
  unsubscribeCalendar,
  useCalendars,
} from '../store/calendars.ts';
import { toast } from '../store/toasts.ts';
import { closeDialog } from '../store/ui.ts';
import { Modal } from './Modal.tsx';

const ago = (ms: number) => {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
};

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Add a calendar — subscribe by its iCal address, or import an .ics file — or edit / remove one.
 * An imported calendar is updated by importing (or dropping) a newer export.
 */
export function CalendarDialog({ calendarId }: { calendarId: string | null }) {
  const calendars = useCalendars();
  const existing = calendarId ? calendars.find((c) => c.id === calendarId) : undefined;
  const now = useNow(30_000);
  const [url, setUrl] = useState('');
  const [name, setName] = useState(existing?.name ?? '');
  const [color, setColor] = useState(
    existing?.color ?? PROJECT_COLORS[(calendars.length + 6) % PROJECT_COLORS.length],
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const isFile = existing?.source === 'file';

  /** Imports the chosen file: a new calendar, or a newer export of this one. */
  const importFile = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const imported = await importCalendarFiles(
      [...files],
      existing ? { calendarId: existing.id } : { name: name.trim() || undefined, color },
    );
    setBusy(false);
    if (imported > 0) closeDialog();
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (existing) {
        await saveCalendar(existing.id, {
          url: url.trim() || undefined,
          name: name.trim() || existing.name,
          color,
        });
        toast('Calendar saved');
      } else {
        const added = await subscribeCalendar({ url, name: name.trim() || undefined, color });
        toast(`Subscribed to ${added.name} — its events show in the week and day views`);
      }
      closeDialog();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  };

  const refresh = async () => {
    setBusy(true);
    try {
      await refreshCalendarFeeds();
    } catch (e) {
      setError(message(e));
    }
    setBusy(false);
  };

  return (
    <Modal onClose={closeDialog} label={existing ? 'Edit calendar' : 'Add a calendar'}>
      <div className="dialog-head">
        <span className="crumb">
          <CalendarDays size={12} />
          {existing ? 'Edit calendar' : 'Add a calendar'}
        </span>
        <span className="spacer" />
        <button className="btn icon sm" onClick={closeDialog} aria-label="Close">
          <X size={15} />
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="dialog-body cal-dialog">
          <input
            ref={fileInput}
            type="file"
            accept=".ics,.ical,text/calendar"
            hidden
            data-testid="calendar-file"
            onChange={(e) => void importFile(e.target.files)}
          />
          {isFile ? (
            <div className="cal-file-info">
              <p>
                Imported from <b>{existing.fileName}</b>
                {existing.fetchedAt ? `, ${ago(now - existing.fetchedAt)}` : ''}. Export a newer
                copy from your calendar and drop it anywhere in the app to update it — or choose it
                here.
              </p>
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => fileInput.current?.click()}
              >
                <FileUp size={14} />
                Import a newer export…
              </button>
            </div>
          ) : (
            <>
              <label className="cal-label" htmlFor="calendar-url">
                {existing ? 'iCal address' : 'Paste the calendar’s iCal address'}
              </label>
              <textarea
                id="calendar-url"
                className="input cal-url"
                autoFocus
                rows={2}
                spellCheck={false}
                placeholder={
                  existing
                    ? `From ${existing.host} — paste a new address to replace it`
                    : 'https://calendar.google.com/calendar/ical/…/basic.ics'
                }
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void save();
                  }
                }}
              />
              <details className="cal-help" open={!existing}>
                <summary>Where do I find it?</summary>
                <ul>
                  <li>
                    <b>Google Calendar</b>: Settings → your calendar (under “Settings for my
                    calendars”) → <i>Integrate calendar</i> → <i>Secret address in iCal format</i>.
                  </li>
                  <li>
                    <b>Outlook / Microsoft 365</b>: Settings → Calendar → Shared calendars →{' '}
                    <i>Publish a calendar</i> → the ICS link.
                  </li>
                  <li>
                    <b>iCloud</b>: share the calendar as a <i>Public Calendar</i> and copy its
                    webcal:// link.
                  </li>
                </ul>
              </details>
              <p className="cal-secret">
                <ShieldCheck size={13} />
                The address works like a password. It’s kept only in your local database and only
                sent to the calendar’s own server. Events you declined are left out.
              </p>
              {!existing && (
                <div className="cal-file-option">
                  <span className="cal-or">Can only export your calendar?</span>
                  <button
                    type="button"
                    className="btn secondary sm"
                    disabled={busy}
                    onClick={() => fileInput.current?.click()}
                  >
                    <FileUp size={13} />
                    Import an .ics file…
                  </button>
                  <span className="field-hint">
                    Or drop it anywhere in the app. Dropping a newer export later updates it.
                  </span>
                </div>
              )}
            </>
          )}

          <div className="field-row" style={{ marginTop: 14 }}>
            <label htmlFor="calendar-name">Name</label>
            <input
              id="calendar-name"
              className="input"
              placeholder={existing ? '' : 'The calendar’s own name'}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="field-row">
            <label>Color</label>
            <div className="swatches">
              {PROJECT_COLORS.map((c) => (
                <button
                  type="button"
                  key={c}
                  className="swatch"
                  style={{ '--c': c } as React.CSSProperties}
                  aria-pressed={c === color}
                  aria-label={c}
                  onClick={() => setColor(c)}
                >
                  {c === color && <Check size={12} strokeWidth={3} />}
                </button>
              ))}
            </div>
          </div>
          {existing && !isFile && (
            <div className={`cal-status ${existing.error ? 'bad' : ''}`}>
              {existing.error
                ? existing.error
                : existing.fetchedAt
                  ? `Updated ${ago(now - existing.fetchedAt)} from ${existing.host}`
                  : `Not fetched yet`}
              <button type="button" className="btn sm" onClick={refresh} disabled={busy}>
                <RefreshCw size={12} />
                Refresh now
              </button>
            </div>
          )}
          {error && (
            <div className="dialog-error" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="dialog-foot">
          {existing && (
            <button
              type="button"
              className="btn danger"
              onClick={() => {
                void unsubscribeCalendar(existing.id).then(
                  () => {
                    toast(
                      isFile ? `Removed ${existing.name}` : `Unsubscribed from ${existing.name}`,
                    );
                    closeDialog();
                  },
                  (e: unknown) => setError(message(e)),
                );
              }}
            >
              <Trash2 size={14} />
              {isFile ? 'Remove' : 'Unsubscribe'}
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn primary"
            disabled={busy || (!existing && !url.trim())}
          >
            {busy ? 'Checking…' : existing ? 'Save' : 'Subscribe'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
