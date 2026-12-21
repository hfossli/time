/**
 * The email that signs someone in: a six-digit code and a link, either of which works once. How it's
 * sent is up to where Time runs: Cloudflare Email Service on Cloudflare (worker/index.ts), printed in
 * the terminal on a computer (`printMail`), kept in memory for the e2e tests (`outbox`).
 */

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  /** Where the codes go: by email, or printed where the server runs (a computer without email). */
  readonly delivery: 'email' | 'terminal';
  send(mail: Mail): Promise<void>;
  /** Only the e2e tests' outbox: the last mail sent to an address. */
  last?(to: string): Mail | undefined;
}

const escape = (text: string) => text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** The sign-in email: for an existing account, or for one that verifying the email creates. */
export function signInMail(input: {
  to: string;
  code: string;
  link: string;
  newAccount: boolean;
  minutes: number;
}): Mail {
  const { to, code, link, newAccount, minutes } = input;
  const purpose = newAccount ? 'create your Time account' : 'sign in to Time';
  const opens = newAccount ? 'Or open this link to create it:' : 'Or open this link to sign in:';
  const note = `The code and the link work once, for ${minutes} minutes. If you didn’t ask for this, ignore this email — nothing happens without them.`;
  return {
    to,
    subject: `${code} is your Time code`,
    text: `Your code to ${purpose}:\n\n    ${code}\n\n${opens}\n${link}\n\n${note}\n`,
    html: `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f6f6f7;font:15px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1c1d21">
<div style="max-width:440px;margin:0 auto;background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 16px;font-weight:600">Time</p>
<p style="margin:0 0 8px">Your code to ${purpose}:</p>
<p style="margin:0 0 20px;font:600 32px/1.2 ui-monospace,Menlo,monospace;letter-spacing:6px">${code}</p>
<p style="margin:0 0 20px"><a href="${escape(link)}" style="display:inline-block;background:#5e6ad2;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">${newAccount ? 'Create my account' : 'Sign in to Time'}</a></p>
<p style="margin:0;color:#6b6f76;font-size:13px">${escape(note)}</p>
</div>
</body></html>`,
  };
}

/** On a computer without email: the code is printed in the terminal running Time. */
export const printMail: Mailer = {
  delivery: 'terminal',
  async send(mail) {
    console.log(`\n✉️  To ${mail.to} — ${mail.subject}\n\n${mail.text}`);
  },
};

/** Keeps what's sent in memory, for the e2e tests to read (TIME_TEST_MAIL=1). */
export function outbox(): Mailer {
  const sent = new Map<string, Mail>();
  return {
    delivery: 'email',
    async send(mail) {
      sent.set(mail.to, mail);
    },
    last: (to) => sent.get(to),
  };
}
