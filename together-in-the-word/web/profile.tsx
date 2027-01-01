// Profile: photo, name, translation, notifications, install help, account.
import { useEffect, useState } from 'react';
import { api, failed, installed, isIos, notify, passwordKey, pushOff, pushOn, pushState, refresh, savePrefs, signOut, store, thisDevice, toast, useStore, VERSIONS } from './lib';
import { Avatar, Button, Field, Icon, Link, Out, Sheet, Switch } from './ui';

const val = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
async function toJpeg(file: File) { // square, 256px, stripped of location and camera data
  const url = URL.createObjectURL(file), img = new Image();
  try { img.src = url; await img.decode(); } catch { throw new Error('That photo could not be opened. Try a different one.'); } finally { URL.revokeObjectURL(url); }
  const c = document.createElement('canvas'), n = Math.min(img.naturalWidth, img.naturalHeight), g = c.getContext('2d')!; c.width = c.height = 256;
  g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256); g.drawImage(img, (img.naturalWidth - n) / 2, (img.naturalHeight - n) / 2, n, n, 0, 0, 256, 256);
  return c.toDataURL('image/jpeg', .82).split(',')[1];
}
export function ProfilePage() {
  const s = useStore(), me = s.me!, [name, setName] = useState(me.name), [color, setColor] = useState(me.color), [sheet, setSheet] = useState('');
  const photo = async (file?: File) => { try { me.photo = (await api('PUT', '/me/photo', { jpeg: file ? await toJpeg(file) : null })).photo; notify(); toast(file ? 'Photo saved' : 'Photo removed'); } catch (e) { failed(e); } };
  return <div className="profile"><h1>Profile</h1>
    {me.role === 'admin' && <Link to="/admin" className="card adminlink"><span><b>Manage the group</b><small>Invitations, members, announcements, start date, readings and recap links</small></span><Icon n="right" size={20} /></Link>}
    <section className="card pad me"><Avatar p={{ ...me, name: name || me.name, color }} size={84} />
      <div className="row row--wrap"><label className="btn btn--soft filebtn">{me.photo ? 'Change photo' : 'Add a photo'}<input type="file" accept="image/*" className="sr" onChange={e => { const f = e.currentTarget.files?.[0]; if (f) photo(f); e.currentTarget.value = ''; }} /></label>{me.photo && <Button kind="text" act={() => photo()}>Remove photo</Button>}</div>
      <Field id="pname" label="Display name" value={name} maxLength={40} onChange={e => setName(e.currentTarget.value)} />
      <fieldset className="tones"><legend>Your color</legend>{Array.from({ length: 8 }, (_, i) => <label key={i} className={`tone${i}`}><input type="radio" name="tone" className="sr" checked={color === i} aria-label={`Color ${i + 1}`} onChange={() => setColor(i)} /><Icon n="check" size={18} /></label>)}</fieldset>
      <p className="aside">Signed in as {me.email}</p>
      <Button disabled={!name.trim() || (name.trim() === me.name && color === me.color)} act={async () => { await savePrefs({ name, color }); toast('Profile saved'); }}>Save profile</Button></section>
    <section><h2>Bible translation</h2><div className="field"><label htmlFor="ver">For YouVersion links</label><select id="ver" value={me.version} onChange={async e => { try { await savePrefs({ version: e.currentTarget.value }); toast('Translation saved'); } catch (x) { failed(x); } }}>{Object.entries(VERSIONS).map(([k, [, n]]) => <option value={k} key={k}>{n} ({k})</option>)}</select><small>Text inside this app is the World English Bible, which is free to share.</small></div></section>
    <Notifications />
    {!installed() && <section id="install"><h2>Put it on your home screen</h2><div className="card pad">
      <h3>iPhone and iPad</h3><ol><li>Open this page in Safari.</li><li>Tap the Share button.</li><li>Tap Add to Home Screen, then Add.</li></ol>
      <h3>Android</h3><ol><li>Open this page in Chrome.</li><li>Tap the three-dot menu.</li><li>Tap Add to Home screen, then Install.</li></ol>
      <p className="aside">On iPhone you may need to sign in once more the first time you open it from the icon.</p></div></section>}
    <section><h2>Account</h2><div className="stack"><Button kind="soft" act={() => setSheet('password')}>Change password</Button><Button kind="soft" act={signOut}>Sign out</Button><Button kind="text" act={() => setSheet('delete')}>Delete my account</Button></div></section>
    <footer className="credits"><p>We follow the chronological plan from <Out href="https://www.thebiblerecap.com">The Bible Recap</Out> with Tara-Leigh Cobble, at half the pace. The plan, videos and podcast belong to them and play from their own channels.</p><p>Scripture is from the World English Bible, which is in the public domain.</p><p>This is a private project for our group. It is not run or endorsed by The Bible Recap or YouVersion.</p></footer>
    {sheet === 'password' && <Sheet title="Change password" close={() => setSheet('')}><form><input type="email" autoComplete="username" value={me.email} hidden readOnly />
      <Field id="old" label="Current password" type="password" autoComplete="current-password" /><Field id="new1" label="New password" type="password" autoComplete="new-password" hint="At least 10 characters." /><Field id="new2" label="New password again" type="password" autoComplete="new-password" />
      <Button type="submit" act={async () => { if (val('new1').length < 10) throw new Error('Use at least 10 characters for your password.'); if (val('new1') !== val('new2')) throw new Error('The two new passwords do not match.'); await api('POST', '/me/password', { oldKey: await passwordKey(val('old'), me.email), key: await passwordKey(val('new1'), me.email) }); setSheet(''); toast('Password changed. Other devices were signed out.'); }}>Save new password</Button></form></Sheet>}
    {sheet === 'delete' && <Sheet title="Delete my account" close={() => setSheet('')}><p>This erases your progress, comments and hearts for good. It cannot be undone.</p><form><Field id="delpw" label="Your password" type="password" autoComplete="current-password" />
      <Button kind="danger" type="submit" act={async () => { await api('POST', '/me/delete', { key: await passwordKey(val('delpw'), me.email) }); sessionStorage.clear(); localStorage.removeItem('titw-schedule'); await refresh(); toast('Your account was deleted'); }}>Delete everything</Button></form></Sheet>}
  </div>;
}
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(i >> 1).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const spoken = (t: string) => new Date('2027-01-01T' + t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
function Notifications() {
  const s = useStore(), me = s.me!, [on, setOn] = useState<boolean | null>(null), state = pushState();
  useEffect(() => { thisDevice().then(d => setOn(!!d && Notification.permission === 'granted')); }, []);
  if (!s.pushKey) return null;
  return <section><h2>Notifications</h2><div className="card pad">
    {state === 'unsupported' ? <p>{isIos() && !installed() ? 'On iPhone, notifications work after you add the app to your home screen. Follow the steps below, open it from the icon, then come back here.' : 'This browser does not support notifications. Everything else still works.'}</p>
      : state === 'blocked' ? <p>Notifications are blocked for this app. Allow them in your phone’s settings, then open this page again.</p>
      : <><Switch on={!!on} label="Notifications on this device" set={async v => { if (v) { await pushOn(); await savePrefs({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone }); } else await pushOff(); setOn(v); toast(v ? 'Notifications are on' : 'Notifications are off'); }} />
        {on && <><div className="field"><label htmlFor="remind">Daily reading reminder</label><select id="remind" value={me.remindAt || ''} onChange={async e => { try { await savePrefs({ remindAt: e.currentTarget.value || null, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }); toast('Reminder saved'); } catch (x) { failed(x); } }}><option value="">Off</option>{TIMES.map(t => <option value={t} key={t}>{spoken(t)}</option>)}</select><small>Skipped on days you have already read.</small></div>
          <Switch on={me.notifyReplies} label="Replies to my comments" set={v => savePrefs({ notifyReplies: v })} /><Switch on={me.notifyNews} label="Group announcements" set={v => savePrefs({ notifyNews: v })} />
          <Button kind="text" act={async () => { const { sent } = await api('POST', '/me/push/test'); toast(sent ? 'Test sent' : 'The test could not be delivered. Turn notifications off and on again.', !sent); }}>Send a test</Button></>}</>}
    <p className="aside">Optional. iPhone needs iOS 16.4 or later and the home screen app. Battery saver can delay them on some phones.</p></div></section>;
}
