import { Clock, KeyRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Me } from '../../shared/types.ts';
import {
  offerPasskeyAutofill,
  passkeysSupported,
  sendCode,
  signInLinkProblem,
  signInWithCode,
  signInWithPasskey,
} from '../store/auth.ts';

/** The code is six digits; spaces and dashes typed or pasted along are left out. */
const digitsOf = (text: string) => text.replace(/\D/g, '').slice(0, 6);

/**
 * The page before the app: sign in with a passkey, or with a code sent by email (or the email's link).
 * There's no separate sign-up: the code to an email without an account makes the account.
 */
export function SignIn({ me }: { me: Me }) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(signInLinkProblem);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passkeys = passkeysSupported();
  const terminal = me.delivery === 'terminal';

  // Passkeys saved for this site show up in the email field's suggestions.
  useEffect(() => {
    if (step !== 'email' || !passkeys) return;
    return offerPasskeyAutofill(setError);
  }, [step, passkeys]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    run(async () => {
      if (!email.trim()) throw new Error('Type your email address');
      await sendCode(email);
      setCode('');
      setStep('code');
    });

  const verify = (typed: string) =>
    run(async () => {
      if (typed.length !== 6) throw new Error('The code is the 6 digits in the email');
      await signInWithCode(email, typed);
    });

  const sendAgain = () =>
    run(async () => {
      await sendCode(email);
      setCode('');
      setNotice(terminal ? 'A new code is in the terminal.' : 'A new code is on its way.');
    });

  const brand = (
    <div className="auth-brand">
      <span className="ws-logo">
        <Clock size={13} strokeWidth={2.5} />
      </span>
      Time
    </div>
  );
  const messages = (
    <>
      {error && (
        <div className="dialog-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="auth-sent" role="status">
          {notice}
        </div>
      )}
    </>
  );

  if (step === 'code')
    return (
      <div className="auth">
        <form
          className="auth-card"
          aria-labelledby="auth-title"
          onSubmit={(e) => {
            e.preventDefault();
            void verify(code);
          }}
        >
          {brand}
          <h1 className="auth-title" id="auth-title">
            {terminal ? 'Check the terminal' : 'Check your email'}
          </h1>
          <p className="auth-lead">
            {terminal ? (
              <>
                There’s no email on this computer: the code for <strong>{email}</strong> is printed
                in the terminal where Time runs.
              </>
            ) : (
              <>
                We sent a code to <strong>{email}</strong>. Type it here, or open the link in the
                email.
              </>
            )}
          </p>
          <label className="auth-field">
            <span>Code</span>
            <input
              className="input auth-code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              autoFocus
              value={code}
              onChange={(e) => {
                const typed = digitsOf(e.target.value);
                setCode(typed);
                // All six digits (typed, pasted or filled in from the email): go.
                if (typed.length === 6 && !busy) void verify(typed);
              }}
            />
          </label>
          {messages}
          <button type="submit" className="btn primary auth-submit" disabled={busy}>
            Continue
          </button>
          <div className="auth-switch">
            <button type="button" className="link" disabled={busy} onClick={() => void sendAgain()}>
              Send a new code
            </button>
            {' · '}
            <button
              type="button"
              className="link"
              onClick={() => {
                setStep('email');
                setError(null);
                setNotice(null);
              }}
            >
              Use another email
            </button>
          </div>
        </form>
      </div>
    );

  return (
    <div className="auth">
      <form
        className="auth-card"
        aria-labelledby="auth-title"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {brand}
        <h1 className="auth-title" id="auth-title">
          {me.existingData ? 'Make your account' : 'Sign in'}
        </h1>
        {me.existingData ? (
          <p className="auth-note">
            The hours already on this computer will belong to the first account you make.
          </p>
        ) : (
          <p className="auth-lead">
            {me.signup
              ? 'We’ll send a code to your email. New here? The code makes your account.'
              : 'We’ll send a code to your email.'}
          </p>
        )}
        <label className="auth-field">
          <span>Email</span>
          <input
            className="input"
            type="email"
            name="email"
            autoComplete="username webauthn"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {messages}
        <button type="submit" className="btn primary auth-submit" disabled={busy}>
          Continue with email
        </button>
        {passkeys && (
          <>
            <div className="auth-or">
              <span>or</span>
            </div>
            <button
              type="button"
              className="btn secondary auth-submit"
              disabled={busy}
              onClick={() => void run(signInWithPasskey)}
            >
              <KeyRound size={14} />
              Sign in with a passkey
            </button>
          </>
        )}
      </form>
    </div>
  );
}
