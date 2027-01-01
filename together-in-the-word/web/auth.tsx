// Sign in, join by invitation, first-time setup, confirm email, reset password.
import { useEffect, useState } from 'react';
import { api, go, passwordKey, refresh, store, toast } from './lib';
import { Button, Field, Link, Art } from './ui';

const val = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
function newPassword() {
  const a = val('password');
  if (a.length < 10) throw new Error('Use at least 10 characters for your password.');
  if (a !== val('password2')) throw new Error('The two passwords do not match.');
  return a;
}
const NewPassword = () => <>
  <Field id="password" label="Password" type="password" autoComplete="new-password" hint="At least 10 characters. A few words together works well." />
  <Field id="password2" label="Password again" type="password" autoComplete="new-password" />
</>;
const Frame = ({ title, children }: { title: string; children: any }) => <main className="page page--narrow auth"><Art n="corner" /><p className="auth__app">Together in the Word</p><h1>{title}</h1>{children}</main>;

async function enter(message: string) {
  await refresh();
  if (!store.me && !store.verify) throw new Error('Your browser did not keep you signed in. Allow cookies for this site and try again.');
  go('/', true); if (store.me) toast(message);
}

export function Auth({ path }: { path: string }) {
  if (path === '/reset') return <Reset />;
  if (store.verify) return <Verify email={store.verify} />;
  if (path === '/join') return <Join />;
  if (path === '/setup' || store.needsSetup) return <Setup />;
  if (path === '/forgot') return <Forgot />;
  return <SignIn />;
}

function SignIn() {
  return <Frame title="Sign in"><form>
    <Field id="email" label="Email" type="email" autoComplete="username" inputMode="email" />
    <Field id="password" label="Password" type="password" autoComplete="current-password" />
    <Button type="submit" act={async () => { const email = val('email'); await api('POST', '/login', { email, key: await passwordKey(val('password'), email) }); await enter('Welcome back'); }}>Sign in</Button>
    <p className="quiet"><Link to="/forgot">Forgot your password?</Link></p>
    <p className="quiet">New here? This group is private. Open the invitation link your group sent you.</p>
  </form></Frame>;
}
function Join() {
  const [info, setInfo] = useState<any>(null), [error, setError] = useState(''), token = location.hash.slice(1);
  useEffect(() => { api('POST', '/invite', { token }).then(setInfo, e => setError(e.message)); }, []);
  if (error) return <Frame title="This invitation has ended"><p>{error}</p><p>Already have an account? <Link to="/signin">Sign in</Link></p></Frame>;
  if (!info) return <Frame title="Opening your invitation"><span className="spinner" /></Frame>;
  return <Frame title={`Join ${info.groupName}`}><p>We are reading the whole Bible in the order it happened, a little each day for two years. Create your account to start.</p><form>
    <Field id="name" label="Your name" autoComplete="name" maxLength={40} placeholder="What your friends call you" />
    <Field id="email" label="Email" type="email" autoComplete="username" inputMode="email" defaultValue={info.email || ''} readOnly={!!info.email} hint={info.email ? 'This invitation is only for this address.' : undefined} />
    <NewPassword />
    <Button type="submit" act={async () => { const email = val('email'), pw = newPassword(); await api('POST', '/join', { token, name: val('name'), email, color: Math.floor(Math.random() * 8), key: await passwordKey(pw, email) }); await enter('Welcome to the group'); }}>Create my account</Button>
    <p className="quiet">Already have an account? <Link to="/signin">Sign in</Link></p>
  </form></Frame>;
}
function Setup() {
  return <Frame title="Set up your group"><p>You need the setup code from when the app was published. This page closes for good once the group exists.</p><form>
    <Field id="code" label="Setup code" autoComplete="off" />
    <Field id="group" label="Group name" maxLength={60} placeholder="e.g. Tuesday Night Girls" />
    <Field id="start" label="First day of reading" type="date" defaultValue="2027-01-01" hint="You can change this later without losing anything." />
    <Field id="name" label="Your name" autoComplete="name" maxLength={40} />
    <Field id="email" label="Email" type="email" autoComplete="username" inputMode="email" />
    <NewPassword />
    <Button type="submit" act={async () => { const email = val('email'), pw = newPassword(); await api('POST', '/setup', { code: val('code'), groupName: val('group'), startDate: val('start'), name: val('name'), email, key: await passwordKey(pw, email) }); await enter('Your group is ready'); }}>Create the group</Button>
  </form></Frame>;
}
function Verify({ email }: { email: string }) {
  return <Frame title="Check your email"><p>We sent a 6-digit code to {email}.</p><form>
    <Field id="code" label="Code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} />
    <Button type="submit" act={async () => { await api('POST', '/verify', { code: val('code') }); await enter('Welcome to the group'); }}>Confirm my email</Button>
    <Button kind="text" act={async () => { await api('POST', '/verify/resend'); toast('New code sent'); }}>Send a new code</Button>
    <Button kind="text" act={async () => { await api('POST', '/logout'); await refresh(); }}>Use a different account</Button>
  </form></Frame>;
}
function Forgot() {
  const [mail, setMail] = useState<boolean | null>(null), [sent, setSent] = useState(false);
  useEffect(() => { api('GET', '/config').then(c => setMail(c.email), () => setMail(false)); }, []);
  return <Frame title="Forgot your password?">
    {sent ? <p>If that email has an account, a reset link is on its way. It works for one hour.</p>
      : mail === null ? <span className="spinner" />
      : mail ? <form><Field id="email" label="Email" type="email" autoComplete="username" /><Button type="submit" act={async () => { await api('POST', '/forgot', { email: val('email') }); setSent(true); }}>Email me a reset link</Button></form>
      : <p>Ask your group admin for a reset link. They can make one from the Manage page, and it works for 48 hours.</p>}
    <p className="quiet"><Link to="/signin">Back to sign in</Link></p>
  </Frame>;
}
function Reset() {
  const [info, setInfo] = useState<any>(null), [error, setError] = useState(''), token = location.hash.slice(1);
  useEffect(() => { api('POST', '/reset/check', { token }).then(setInfo, e => setError(e.message)); }, []);
  if (error) return <Frame title="This link has ended"><p>{error}</p><p><Link to="/signin">Go to sign in</Link></p></Frame>;
  if (!info) return <Frame title="Opening your link"><span className="spinner" /></Frame>;
  return <Frame title="Choose a new password"><p>For {info.name}, {info.email}</p><form>
    <input type="email" autoComplete="username" value={info.email} hidden readOnly /><NewPassword />
    <Button type="submit" act={async () => { await api('POST', '/reset', { token, key: await passwordKey(newPassword(), info.email) }); await enter('Password changed'); }}>Save new password</Button>
  </form></Frame>;
}
