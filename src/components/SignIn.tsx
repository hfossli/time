import { Clock, KeyRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Me } from '../../shared/types.ts';
import {
  offerPasskeyAutofill,
  passkeysSupported,
  signIn,
  signInWithPasskey,
  signUp,
  signUpWithPasskey,
} from '../store/auth.ts';

type Mode = 'signin' | 'signup';

/** The page before the app: sign in with an email and a password or a passkey, or create an account. */
export function SignIn({ me }: { me: Me }) {
  const [mode, setMode] = useState<Mode>(me.existingData ? 'signup' : 'signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passkeys = passkeysSupported();
  const signingIn = mode === 'signin';

  // Passkeys saved for this site show up in the email field's suggestions.
  useEffect(() => {
    if (mode !== 'signin' || !passkeys) return;
    return offerPasskeyAutofill(setError);
  }, [mode, passkeys]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const switchTo = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  const submit = () =>
    run(async () => {
      if (!email.trim()) throw new Error('Type your email address');
      if (signingIn) await signIn(email, password);
      else await signUp(email, password);
    });

  const withPasskey = () =>
    run(async () => {
      if (signingIn) await signInWithPasskey();
      else if (!email.trim()) throw new Error('Type your email address first');
      else await signUpWithPasskey(email);
    });

  return (
    <div className="auth">
      <form
        className="auth-card"
        aria-label={signingIn ? 'Sign in' : 'Create an account'}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="auth-brand">
          <span className="ws-logo">
            <Clock size={13} strokeWidth={2.5} />
          </span>
          Time
        </div>
        <h1 className="auth-title">{signingIn ? 'Sign in' : 'Create your account'}</h1>
        {!signingIn && me.existingData && (
          <p className="auth-note">
            The hours already on this computer will belong to the first account you create.
          </p>
        )}
        <label className="auth-field">
          <span>Email</span>
          <input
            className="input"
            type="email"
            name="email"
            autoComplete={signingIn ? 'username webauthn' : 'username'}
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="auth-field">
          <span>Password</span>
          <input
            className="input"
            type="password"
            name="password"
            autoComplete={signingIn ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {!signingIn && <span className="field-hint">At least 8 characters.</span>}
        </label>
        {error && (
          <div className="dialog-error" role="alert">
            {error}
          </div>
        )}
        <button type="submit" className="btn primary auth-submit" disabled={busy}>
          {signingIn ? 'Sign in' : 'Create account'}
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
              onClick={() => void withPasskey()}
            >
              <KeyRound size={14} />
              {signingIn ? 'Sign in with a passkey' : 'Create account with a passkey'}
            </button>
          </>
        )}
        <div className="auth-switch">
          {signingIn ? (
            me.signup && (
              <>
                New here?{' '}
                <button type="button" className="link" onClick={() => switchTo('signup')}>
                  Create an account
                </button>
              </>
            )
          ) : (
            <>
              Have an account?{' '}
              <button type="button" className="link" onClick={() => switchTo('signin')}>
                Sign in
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
