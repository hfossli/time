import { useQuery } from '@tanstack/react-query';
import { CircleUserRound, LogOut, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import {
  accountQuery,
  changeEmail,
  changePassword,
  deleteAccount,
  signOut,
  signOutOthers,
  useAccount,
} from '../store/account.ts';
import { toast } from '../store/toasts.ts';
import { closeDialog } from '../store/ui.ts';
import { Modal } from './Modal.tsx';

type Section = 'email' | 'password' | 'delete' | null;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Your Account: email, password, Sessions on other devices, deleting it, signing out. */
export function AccountDialog() {
  const account = useAccount();
  const details = useQuery(accountQuery);
  const [open, setOpen] = useState<Section>(null);
  const others = (details.data?.sessions ?? 1) - 1;

  const endOthers = async () => {
    try {
      const ended = await signOutOthers();
      toast(ended === 1 ? 'Signed out 1 other session' : `Signed out ${ended} other sessions`);
    } catch (e) {
      toast(message(e), { tone: 'error' });
    }
  };

  return (
    <Modal onClose={closeDialog} narrow label="Account">
      <div className="dialog-head">
        <span className="crumb">
          <CircleUserRound size={12} />
          Account
        </span>
        <span className="spacer" />
        <button className="btn icon sm" onClick={closeDialog} aria-label="Close">
          <X size={15} />
        </button>
      </div>
      <div className="dialog-body account">
        <div className="account-email" data-testid="account-email">
          {account?.email}
        </div>

        <Row
          title="Email"
          action="Change email"
          open={open === 'email'}
          onToggle={() => setOpen(open === 'email' ? null : 'email')}
        >
          <EmailForm current={account?.email ?? ''} onDone={() => setOpen(null)} />
        </Row>
        <Row
          title="Password"
          action="Change password"
          open={open === 'password'}
          onToggle={() => setOpen(open === 'password' ? null : 'password')}
        >
          <PasswordForm onDone={() => setOpen(null)} />
        </Row>
        <div className="account-row">
          <div className="grow">
            <div className="account-title">Other sessions</div>
            <div className="field-hint" data-testid="other-sessions">
              {others === 0
                ? 'Signed in only here'
                : `Also signed in on ${others} other ${others === 1 ? 'device or browser' : 'devices or browsers'}`}
            </div>
          </div>
          <button
            className="btn secondary sm"
            disabled={others === 0}
            onClick={() => void endOthers()}
          >
            Sign out other sessions
          </button>
        </div>
        <Row
          title="Delete account"
          hint="Deletes your account and all your time, projects, notes and calendars"
          action="Delete account…"
          danger
          open={open === 'delete'}
          onToggle={() => setOpen(open === 'delete' ? null : 'delete')}
        >
          <DeleteForm />
        </Row>
      </div>
      <div className="dialog-foot">
        <span className="spacer" />
        <button className="btn secondary" onClick={() => void signOut()}>
          <LogOut size={14} />
          Sign out
        </button>
      </div>
    </Modal>
  );
}

function Row(props: {
  title: string;
  hint?: string;
  action: string;
  danger?: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="account-section">
      <div className="account-row">
        <div className="grow">
          <div className="account-title">{props.title}</div>
          {props.hint && <div className="field-hint">{props.hint}</div>}
        </div>
        <button
          className={`btn secondary sm ${props.danger ? 'danger' : ''}`}
          aria-expanded={props.open}
          onClick={props.onToggle}
        >
          {props.open ? 'Cancel' : props.action}
        </button>
      </div>
      {props.open && props.children}
    </div>
  );
}

/** A small form: fields, an error line and a submit button that's busy while it saves. */
function Form(props: {
  label: string;
  submit: string;
  danger?: boolean;
  onSubmit: () => Promise<void>;
  children: ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="account-form"
      aria-label={props.label}
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        setBusy(true);
        props.onSubmit().then(
          () => setBusy(false),
          (err: unknown) => {
            setError(message(err));
            setBusy(false);
          },
        );
      }}
    >
      {props.children}
      {error && (
        <div className="dialog-error" role="alert">
          {error}
        </div>
      )}
      <button
        className={`btn sm ${props.danger ? 'danger-solid' : 'primary'}`}
        type="submit"
        disabled={busy}
      >
        {props.submit}
      </button>
    </form>
  );
}

function Field(props: {
  label: string;
  type: 'email' | 'password';
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <label className="field-row">
      <span>{props.label}</span>
      <input
        className="input"
        type={props.type}
        autoComplete={props.autoComplete}
        required
        autoFocus={props.autoFocus}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </label>
  );
}

function EmailForm({ current, onDone }: { current: string; onDone: () => void }) {
  const [email, setEmail] = useState(current);
  const [password, setPassword] = useState('');
  return (
    <Form
      label="Change email"
      submit="Save email"
      onSubmit={async () => {
        const account = await changeEmail(email, password);
        toast(`Your email is now ${account.email}`);
        onDone();
      }}
    >
      <Field
        label="New email"
        type="email"
        autoComplete="email"
        autoFocus
        value={email}
        onChange={setEmail}
      />
      <Field
        label="Current password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={setPassword}
      />
    </Form>
  );
}

function PasswordForm({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  return (
    <Form
      label="Change password"
      submit="Save password"
      onSubmit={async () => {
        const ended = await changePassword(password, newPassword);
        toast(
          ended > 0 ? 'Password changed. Your other sessions are signed out.' : 'Password changed',
        );
        onDone();
      }}
    >
      <Field
        label="Current password"
        type="password"
        autoComplete="current-password"
        autoFocus
        value={password}
        onChange={setPassword}
      />
      <Field
        label="New password (at least 8 characters)"
        type="password"
        autoComplete="new-password"
        value={newPassword}
        onChange={setNewPassword}
      />
    </Form>
  );
}

function DeleteForm() {
  const [password, setPassword] = useState('');
  return (
    <Form
      label="Delete account"
      submit="Delete my account and data"
      danger
      onSubmit={() => deleteAccount(password)}
    >
      <p className="field-hint">
        This can’t be undone. Export what you want to keep first (copy rows from the Table).
      </p>
      <Field
        label="Password"
        type="password"
        autoComplete="current-password"
        autoFocus
        value={password}
        onChange={setPassword}
      />
    </Form>
  );
}
