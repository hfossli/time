import { Clock } from 'lucide-react';
import { useState } from 'react';
import { signIn, signUp } from '../store/account.ts';

const MIN_PASSWORD = 8;

/** The page before the app: sign in, or create an Account (when sign-up is open). */
export function SignIn({ signupOpen }: { signupOpen: boolean }) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const creating = mode === 'signup' && signupOpen;

  const submit = async () => {
    setError(null);
    if (creating && password.length < MIN_PASSWORD)
      return setError(`Use at least ${MIN_PASSWORD} characters for the password`);
    setBusy(true);
    try {
      await (creating ? signUp : signIn)(email, password);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <main className="signin">
      <form
        className="signin-card"
        aria-label={creating ? 'Create your account' : 'Sign in'}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="signin-brand">
          <span className="ws-logo">
            <Clock size={13} strokeWidth={2.5} />
          </span>
          Time
        </div>
        <h1>{creating ? 'Create your account' : 'Sign in to Time'}</h1>
        <label className="field-row">
          <span>Email</span>
          <input
            className="input"
            type="email"
            autoComplete="email"
            autoFocus
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="field-row">
          <span>Password</span>
          <input
            className="input"
            type="password"
            autoComplete={creating ? 'new-password' : 'current-password'}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {creating && <span className="field-hint">At least {MIN_PASSWORD} characters</span>}
        </label>
        {error && (
          <div className="dialog-error" role="alert">
            {error}
          </div>
        )}
        <button className="btn primary signin-submit" type="submit" disabled={busy}>
          {creating ? 'Create account' : 'Sign in'}
        </button>
        {signupOpen && (
          <p className="signin-switch">
            {creating ? 'Already have an account?' : 'New to Time?'}{' '}
            <button
              type="button"
              className="link"
              onClick={() => {
                setMode(creating ? 'signin' : 'signup');
                setError(null);
              }}
            >
              {creating ? 'Sign in' : 'Create an account'}
            </button>
          </p>
        )}
      </form>
    </main>
  );
}
