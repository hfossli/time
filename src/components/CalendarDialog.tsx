import { CalendarDays, Check, FileUp, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { PROJECT_COLORS } from '../../shared/types.ts';
import { useNow } from '../hooks.ts';
import { t } from '../lib/i18n.ts';
import { errorText, translateServerError } from '../lib/serverError.ts';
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
import { withNodes } from './withNodes.tsx';

const ago = (ms: number) => {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return t('just now');
  if (minutes < 60) return t('{minutes} min ago', { minutes });
  const hours = Math.round(minutes / 60);
  return hours < 48
    ? t('{hours} h ago', { hours })
    : t('{days} days ago', { days: Math.round(hours / 24) });
};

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
        toast(t('Calendar saved'));
      } else {
        const added = await subscribeCalendar({ url, name: name.trim() || undefined, color });
        toast(
          t('Subscribed to {name} — its events show in the week and day views', {
            name: added.name,
          }),
        );
      }
      closeDialog();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  const refresh = async () => {
    setBusy(true);
    try {
      await refreshCalendarFeeds();
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  };

  return (
    <Modal onClose={closeDialog} label={existing ? t('Edit calendar') : t('Add a calendar')}>
      <div className="dialog-head">
        <span className="crumb">
          <CalendarDays size={12} />
          {existing ? t('Edit calendar') : t('Add a calendar')}
        </span>
        <span className="spacer" />
        <button className="btn icon sm" onClick={closeDialog} aria-label={t('Close')}>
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
                {withNodes(
                  existing.fetchedAt
                    ? t(
                        'Imported from {file}, {ago}. Export a newer copy from your calendar and drop it anywhere in the app to update it — or choose it here.',
                      )
                    : t(
                        'Imported from {file}. Export a newer copy from your calendar and drop it anywhere in the app to update it — or choose it here.',
                      ),
                  {
                    file: <b>{existing.fileName}</b>,
                    ago: existing.fetchedAt ? ago(now - existing.fetchedAt) : '',
                  },
                )}
              </p>
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => fileInput.current?.click()}
              >
                <FileUp size={14} />
                {t('Import a newer export…')}
              </button>
            </div>
          ) : (
            <>
              <label className="cal-label" htmlFor="calendar-url">
                {existing ? t('iCal address') : t('Paste the calendar’s iCal address')}
              </label>
              <textarea
                id="calendar-url"
                className="input cal-url"
                autoFocus
                rows={2}
                spellCheck={false}
                placeholder={
                  existing
                    ? t('From {host} — paste a new address to replace it', { host: existing.host })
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
                <summary>{t('Where do I find it?')}</summary>
                <ul>
                  <li>
                    {withNodes(
                      t(
                        '{app}: Settings → your calendar (under “Settings for my calendars”) → {integrate} → {secret}.',
                      ),
                      {
                        app: <b>{t('Google Calendar')}</b>,
                        integrate: <i>{t('Integrate calendar')}</i>,
                        secret: <i>{t('Secret address in iCal format')}</i>,
                      },
                    )}
                  </li>
                  <li>
                    {withNodes(
                      t(
                        '{app}: Settings → Calendar → Shared calendars → {publish} → the ICS link.',
                      ),
                      {
                        app: <b>Outlook / Microsoft 365</b>,
                        publish: <i>{t('Publish a calendar')}</i>,
                      },
                    )}
                  </li>
                  <li>
                    {withNodes(
                      t('{app}: share the calendar as a {public} and copy its webcal:// link.'),
                      {
                        app: <b>iCloud</b>,
                        public: <i>{t('Public Calendar')}</i>,
                      },
                    )}
                  </li>
                </ul>
              </details>
              <p className="cal-secret">
                <ShieldCheck size={13} />
                {t(
                  'The address works like a password. It’s kept only in your local database and only sent to the calendar’s own server. Events you declined are left out.',
                )}
              </p>
              {!existing && (
                <div className="cal-file-option">
                  <span className="cal-or">{t('Can only export your calendar?')}</span>
                  <button
                    type="button"
                    className="btn secondary sm"
                    disabled={busy}
                    onClick={() => fileInput.current?.click()}
                  >
                    <FileUp size={13} />
                    {t('Import an .ics file…')}
                  </button>
                  <span className="field-hint">
                    {t('Or drop it anywhere in the app. Dropping a newer export later updates it.')}
                  </span>
                </div>
              )}
            </>
          )}

          <div className="field-row" style={{ marginTop: 14 }}>
            <label htmlFor="calendar-name">{t('Name')}</label>
            <input
              id="calendar-name"
              className="input"
              placeholder={existing ? '' : t('The calendar’s own name')}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="field-row">
            <label>{t('Color')}</label>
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
                ? translateServerError(existing.error)
                : existing.fetchedAt
                  ? t('Updated {ago} from {host}', {
                      ago: ago(now - existing.fetchedAt),
                      host: existing.host,
                    })
                  : t('Not fetched yet')}
              <button type="button" className="btn sm" onClick={refresh} disabled={busy}>
                <RefreshCw size={12} />
                {t('Refresh now')}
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
                      isFile
                        ? t('Removed {name}', { name: existing.name })
                        : t('Unsubscribed from {name}', { name: existing.name }),
                    );
                    closeDialog();
                  },
                  (e: unknown) => setError(errorText(e)),
                );
              }}
            >
              <Trash2 size={14} />
              {isFile ? t('Remove') : t('Unsubscribe')}
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn" onClick={closeDialog}>
            {t('Cancel')}
          </button>
          <button
            type="submit"
            className="btn primary"
            disabled={busy || (!existing && !url.trim())}
          >
            {busy ? t('Checking…') : existing ? t('Save') : t('Subscribe')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
