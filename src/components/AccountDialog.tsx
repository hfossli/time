import { CircleUser, Download, KeyRound, LogOut, Plus, Trash2, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { dateFormat } from '../lib/time.ts';
import {
  addPasskey,
  deleteAccount,
  downloadExport,
  importExport,
  passkeysSupported,
  removePasskey,
  setPassword,
  signOut,
  useAccount,
} from '../store/auth.ts';
import { useCalendars } from '../store/calendars.ts';
import { confirmAction } from '../store/confirm.ts';
import { useData } from '../store/data.ts';
import { closeDialog } from '../store/ui.ts';
import { Modal } from './Modal.tsx';

const day = (ms: number) =>
  dateFormat({ day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ms));

/** The signed-in account: its password and passkeys, a copy of its hours, signing out. */
export function AccountDialog() {
  const account = useAccount();
  const empty = useData((s) => s.projects.size + s.entries.size + s.notes.size === 0);
  const noCalendars = useCalendars().length === 0;
  const [changing, setChanging] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const run = async (action: () => Promise<string | null | void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice((await action()) ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const savePassword = () =>
    run(async () => {
      await setPassword(next, account.hasPassword ? current : undefined);
      setChanging(false);
      setCurrent('');
      setNext('');
      return 'Password saved. Other browsers were signed out.';
    });

  return (
    <Modal onClose={closeDialog} narrow label="Account">
      <div className="dialog-head">
        <span className="crumb">
          <CircleUser size={12} />
          Account
        </span>
        <span className="spacer" />
        <button className="btn icon sm" onClick={closeDialog} aria-label="Close">
          <X size={15} />
        </button>
      </div>
      <div className="dialog-body account">
        <div className="account-who">
          <span className="avatar lg" aria-hidden>
            {account.email[0]?.toUpperCase()}
          </span>
          <div>
            <div className="account-email" data-testid="account-email">
              {account.email}
            </div>
            <div className="field-hint">Since {day(account.createdAt)}</div>
          </div>
        </div>

        <section className="account-section" aria-label="Password">
          <h3>Password</h3>
          {changing ? (
            <form
              className="account-form"
              onSubmit={(e) => {
                e.preventDefault();
                void savePassword();
              }}
            >
              <input type="email" hidden readOnly autoComplete="username" value={account.email} />
              {account.hasPassword && (
                <input
                  className="input"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Current password"
                  aria-label="Current password"
                  autoFocus
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                />
              )}
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                placeholder="New password — at least 8 characters"
                aria-label="New password"
                autoFocus={!account.hasPassword}
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
              <div className="account-actions">
                <button type="button" className="btn sm" onClick={() => setChanging(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn primary sm" disabled={busy}>
                  Save password
                </button>
              </div>
            </form>
          ) : (
            <div className="account-row">
              <span className="grow">
                {account.hasPassword
                  ? 'You can sign in with your password.'
                  : 'No password: you sign in with a passkey.'}
              </span>
              <button className="btn secondary sm" onClick={() => setChanging(true)}>
                {account.hasPassword ? 'Change' : 'Set a password'}
              </button>
            </div>
          )}
        </section>

        <section className="account-section" aria-label="Passkeys">
          <h3>Passkeys</h3>
          <p className="field-hint">
            Sign in with your fingerprint, face or screen lock instead of a password.
          </p>
          {account.passkeys.map((k) => (
            <div className="account-row passkey-row" key={k.id} data-testid="passkey">
              <KeyRound size={14} />
              <div className="grow">
                <div>{k.name}</div>
                <div className="field-hint">
                  Added {day(k.createdAt)}
                  {k.usedAt !== null && ` · last used ${day(k.usedAt)}`}
                </div>
              </div>
              <button
                className="btn icon sm danger"
                aria-label={`Remove ${k.name}`}
                title="Remove this passkey"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const ok = await confirmAction({
                      title: `Remove ${k.name}?`,
                      message: 'You won’t be able to sign in with this passkey any more.',
                      confirmLabel: 'Remove passkey',
                      icon: 'remove',
                    });
                    if (!ok) return null;
                    await removePasskey(k.id);
                    return 'Passkey removed.';
                  })
                }
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {passkeysSupported() && (
            <button
              className="btn secondary sm account-add"
              disabled={busy}
              onClick={() => void run(async () => ((await addPasskey()) ? 'Passkey added.' : null))}
            >
              <Plus size={14} />
              Add a passkey
            </button>
          )}
        </section>

        <section className="account-section" aria-label="Your hours">
          <h3>Your hours</h3>
          <div className="account-row">
            <span className="grow field-hint">
              Everything in this account as one file — to keep, or to move to another Time.
            </span>
            <button
              className="btn secondary sm"
              disabled={busy}
              onClick={() => void run(() => downloadExport(account.email))}
            >
              <Download size={14} />
              Download a copy
            </button>
          </div>
          {empty && noCalendars && (
            <div className="account-row">
              <span className="grow field-hint">
                This account is empty. Import a copy downloaded from another Time.
              </span>
              <button
                className="btn secondary sm"
                disabled={busy}
                onClick={() => file.current?.click()}
              >
                <Upload size={14} />
                Import a copy…
              </button>
              <input
                ref={file}
                type="file"
                accept=".json,application/json"
                hidden
                data-testid="import-file"
                onChange={(e) => {
                  const chosen = e.target.files?.[0];
                  e.target.value = '';
                  if (chosen)
                    void run(async () => {
                      const n = await importExport(chosen);
                      return `Imported ${n.entries} entries, ${n.projects} projects, ${n.notes} notes and ${n.calendars} calendars.`;
                    });
                }}
              />
            </div>
          )}
        </section>
        <section className="account-section" aria-label="Delete account">
          <h3>Delete account</h3>
          {deleting ? (
            <form
              className="account-form"
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => deleteAccount(confirmEmail));
              }}
            >
              <span className="field-hint">
                The account and all its hours are deleted for good. Type {account.email} to confirm.
              </span>
              <input
                className="input"
                type="email"
                autoComplete="off"
                placeholder={account.email}
                aria-label="Type your email to confirm"
                autoFocus
                value={confirmEmail}
                onChange={(e) => setConfirmEmail(e.target.value)}
              />
              <div className="account-actions">
                <button type="button" className="btn sm" onClick={() => setDeleting(false)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn sm danger-solid"
                  disabled={busy || confirmEmail.trim().toLowerCase() !== account.email}
                >
                  Delete account and hours
                </button>
              </div>
            </form>
          ) : (
            <div className="account-row">
              <span className="grow field-hint">
                Removes the account and all its hours. Download a copy first to keep them.
              </span>
              <button className="btn secondary sm danger" onClick={() => setDeleting(true)}>
                <Trash2 size={14} />
                Delete account…
              </button>
            </div>
          )}
        </section>
        {error && (
          <div className="dialog-error" role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className="account-notice" role="status">
            {notice}
          </div>
        )}
      </div>
      <div className="dialog-foot">
        <button className="btn" onClick={() => void signOut()}>
          <LogOut size={14} />
          Sign out
        </button>
        <span className="spacer" />
        <button className="btn primary" onClick={closeDialog}>
          Done
        </button>
      </div>
    </Modal>
  );
}
