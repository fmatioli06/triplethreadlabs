import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import './app.css';
import { clampDay, go, loadPlan, notify, plan, refresh, store, todayNumber, useStore } from './lib';
import { Button, Icon, Link, Sprig } from './ui';
import { Auth } from './auth';
import { DayPage } from './day';
import { PlanPage } from './plan';
import { GroupPage } from './group';
import { ProfilePage } from './profile';
import { watchForUpdates } from './update';

const TABS = [['/', 'Today', 'today'], ['/plan', 'Plan', 'plan'], ['/group', 'Group', 'group'], ['/profile', 'Profile', 'profile']];

function App() {
  const s = useStore();
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const f = () => setPath(location.pathname);
    addEventListener('popstate', f); addEventListener('titw:route', f);
    // Coming back to the app picks up progress made on another device, and a new day.
    const wake = () => { if (document.visibilityState === 'visible' && store.me) refresh(); };
    document.addEventListener('visibilitychange', wake);
    return () => { removeEventListener('popstate', f); removeEventListener('titw:route', f); document.removeEventListener('visibilitychange', wake); };
  }, []);

  if (!s.ready) return <div class="splash"><Sprig /><p>Opening your reading</p></div>;
  if (s.offline || !plan.length) return <main class="page page--narrow"><Sprig /><h1>No connection</h1><p>We could not reach your group. Check your internet, then try again.</p><Button act={start}>Try again</Button></main>;
  if (path === '/reset' || !s.me) return <><Auth path={path} /><Toast /></>;

  const m = path.match(/^\/day\/(\d+)$/), today = clampDay(todayNumber());
  const tab = m ? '/' : path;
  let page;
  if (path === '/plan') page = <PlanPage />;
  else if (path === '/group') page = <GroupPage />;
  else if (path === '/profile') page = <ProfilePage />;
  else { const day = m ? clampDay(+m[1]) : today; page = <DayPage key={day} day={day} />; }
  return <>
    <main class="page">{page}</main>
    <nav class="tabs" aria-label="Main">{TABS.map(([to, label, icon]) => <Link key={to} to={to} aria-current={tab === to ? 'page' : undefined}><Icon n={icon} size={24} /><span>{label}</span></Link>)}</nav>
    <Toast />
  </>;
}
const Toast = () => <div class="toastbox" role="status" aria-live="polite">{store.toast && <p class={'toast' + (store.toast.bad ? ' toast--bad' : '')}>{store.toast.text}</p>}</div>;

async function start() {
  try { if (!plan.length) await loadPlan(); } catch { store.ready = true; notify(); return; }
  await refresh();
  if (store.me && ['/join', '/setup', '/signin'].includes(location.pathname)) go('/', true);
}
render(<App />, document.getElementById('app')!);
start();
watchForUpdates();
if ('serviceWorker' in navigator && location.hostname !== 'localhost') navigator.serviceWorker.register('/sw.js').catch(() => {});
