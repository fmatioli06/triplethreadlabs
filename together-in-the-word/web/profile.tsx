// Profile: photo, name, stats, preferences, install help, account.
import { useEffect, useState } from 'preact/hooks';
import { api, DAYS, dateOf, failed, fmt, notify, passwordKey, plan, refresh, stats, store, toast, useStore, version, VERSIONS } from './lib';
import { Avatar, Button, Field, Icon, Out, Sheet } from './ui';

const val = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
async function toJpeg(file: File) { // square, 256px, stripped of location and camera data
  const url = URL.createObjectURL(file), img = new Image();
  try { img.src = url; await img.decode(); } catch { throw new Error('That photo could not be opened. Try a different one.'); } finally { URL.revokeObjectURL(url); }
  const c = document.createElement('canvas'), n = Math.min(img.naturalWidth, img.naturalHeight); c.width = c.height = 256;
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256); g.drawImage(img, (img.naturalWidth - n) / 2, (img.naturalHeight - n) / 2, n, n, 0, 0, 256, 256);
  return c.toDataURL('image/jpeg', .82).split(',')[1];
}
export function ProfilePage() {
  const s = useStore(), me = s.me!, st = stats(), [name, setName] = useState(me.name), [color, setColor] = useState(me.color), [sheet, setSheet] = useState(''), [ver, setVer] = useState(version()), [notes, setNotes] = useState<{ day: number; body: string }[]>([]);
  useEffect(() => { api('GET', '/me/notes').then(r => setNotes(r.notes), () => {}); }, []);
  const ios = /iPhone|iPad/.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;
  const photo = async (file?: File) => { try { me.photo = (await api('PUT', '/me/photo', { jpeg: file ? await toJpeg(file) : null })).photo; notify(); toast(file ? 'Photo saved' : 'Photo removed'); } catch (e) { failed(e); } };
  return <div class="profile"><h1>Profile</h1>
    <section class="card pad me"><Avatar p={{ ...me, name: name || me.name, color }} size={84} />
      <div class="row row--wrap"><label class="btn btn--soft filebtn">{me.photo ? 'Change photo' : 'Add a photo'}<input type="file" accept="image/*" class="sr" onChange={e => { const f = e.currentTarget.files?.[0]; if (f) photo(f); e.currentTarget.value = ''; }} /></label>{me.photo && <Button kind="text" act={() => photo()}>Remove photo</Button>}</div>
      <Field id="pname" label="Display name" value={name} maxLength={40} onInput={e => setName(e.currentTarget.value)} />
      <fieldset class="tones"><legend>Your color</legend>{Array.from({ length: 8 }, (_, i) => <label key={i} class={`tone${i}`}><input type="radio" name="tone" class="sr" checked={color === i} aria-label={`Color ${i + 1}`} onChange={() => setColor(i)} /><Icon n="check" size={18} /></label>)}</fieldset>
      <p class="aside">Signed in as {me.email}</p>
      <Button disabled={!name.trim() || (name.trim() === me.name && color === me.color)} act={async () => { store.me = (await api('PATCH', '/me', { name, color })).me; notify(); toast('Profile saved'); }}>Save profile</Button></section>
    <section><h2>My reading</h2><dl class="stats"><div><dt>of the plan</dt><dd>{st.percent}%</dd></div><div><dt>of {DAYS} days</dt><dd>{st.days}</dd></div><div><dt>readings</dt><dd>{st.parts}</dd></div></dl></section>
    <section><h2>Reading on YouVersion</h2><div class="field"><label for="ver">Translation for YouVersion links</label><select id="ver" value={ver} onChange={e => { localStorage.setItem('titw-version', e.currentTarget.value); setVer(e.currentTarget.value); }}>{Object.entries(VERSIONS).map(([k, [, n]]) => <option value={k} key={k}>{n} ({k})</option>)}</select><small>Text inside this app is the World English Bible.</small></div></section>
    {!standalone && <section><h2>Put it on your home screen</h2><div class="card pad">
      <h3>iPhone and iPad</h3><ol><li>Open this page in Safari.</li><li>Tap the Share button.</li><li>Tap Add to Home Screen, then Add.</li></ol>
      <h3>Android</h3><ol><li>Open this page in Chrome.</li><li>Tap the three-dot menu.</li><li>Tap Add to Home screen, then Install.</li></ol>
      <p class="aside">{ios ? 'You may need to sign in once more the first time you open it from the icon.' : 'It opens full screen, like any other app.'}</p></div></section>}
    <section><h2>Account</h2><div class="stack">
      {/* Private reflections are gone. Anyone who wrote one can still take their words with them. */}
      {notes.length > 0 && <Button kind="soft" act={() => {
        const text = notes.map(n => `Day ${n.day}, ${fmt(dateOf(n.day), { month: 'long', day: 'numeric', year: 'numeric' })}\n${plan[n.day - 1][0]} and ${plan[n.day - 1][1]}\n\n${n.body}\n`).join('\n----------\n\n');
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = 'my-reflections.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }}>Download my reflections</Button>}
      <Button kind="soft" act={() => setSheet('password')}>Change password</Button>
      <Button kind="soft" act={async () => { await api('POST', '/logout'); sessionStorage.clear(); await refresh(); }}>Sign out</Button>
      <Button kind="text" act={() => setSheet('delete')}>Delete my account</Button></div></section>
    <footer class="credits"><p>The reading plan is the <Out href="https://954church.com/bible-reading-plan/">Riverside Church Two Year Bible Reading Plan</Out>, adapted from Robert Murray M’Cheyne.</p><p>Videos are made and owned by <Out href="https://bibleproject.com">BibleProject</Out>, and play from their YouTube channel.</p><p>Scripture is from the World English Bible, which is in the public domain.</p><p>This is a private group project. It is not run or endorsed by Riverside Church, YouVersion or BibleProject.</p></footer>
    {sheet === 'password' && <Sheet title="Change password" close={() => setSheet('')}><form><input type="email" autocomplete="username" value={me.email} hidden readOnly />
      <Field id="old" label="Current password" type="password" autocomplete="current-password" /><Field id="new1" label="New password" type="password" autocomplete="new-password" hint="At least 10 characters." /><Field id="new2" label="New password again" type="password" autocomplete="new-password" />
      <Button type="submit" act={async () => { if (val('new1').length < 10) throw new Error('Use at least 10 characters for your password.'); if (val('new1') !== val('new2')) throw new Error('The two new passwords do not match.'); await api('POST', '/me/password', { oldKey: await passwordKey(val('old'), me.email), key: await passwordKey(val('new1'), me.email) }); setSheet(''); toast('Password changed. Other devices were signed out.'); }}>Save new password</Button></form></Sheet>}
    {sheet === 'delete' && <Sheet title="Delete my account" close={() => setSheet('')}><p>This erases your progress, comments and reactions for good. It cannot be undone.</p><form><Field id="delpw" label="Your password" type="password" autocomplete="current-password" />
      <Button kind="danger" type="submit" act={async () => { await api('POST', '/me/delete', { key: await passwordKey(val('delpw'), me.email) }); sessionStorage.clear(); await refresh(); toast('Your account was deleted'); }}>Delete everything</Button></form></Sheet>}
  </div>;
}
