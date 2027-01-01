import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import './app.css';
import { clampDay, DAYS, go, loadPlan, notify, ready, refresh, schedule, store, todayNumber, useStore } from './lib';
import { Art, Button, Icon, Link } from './ui';
import { Auth } from './auth';
import { Celebrate, DayPage } from './day';
import { PlanPage } from './plan';
import { CommunityPage } from './community';
import { ProgressPage } from './progress';
import { ProfilePage } from './profile';
import { AdminPage } from './admin';

const TABS = [['/', 'Today', 'today'], ['/plan', 'Reading Plan', 'plan'], ['/community', 'Community', 'community'], ['/progress', 'Progress', 'progress'], ['/profile', 'Profile', 'profile']];

function App() {
  const s = useStore(), [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const f = () => setPath(location.pathname);
    addEventListener('popstate', f); addEventListener('titw:route', f);
    // Coming back to the app picks up progress made on another device, and a new day.
    const wake = () => { if (document.visibilityState === 'visible' && (store.me || store.offline)) refresh(); };
    document.addEventListener('visibilitychange', wake); addEventListener('online', wake);
    return () => { removeEventListener('popstate', f); removeEventListener('titw:route', f); document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake); };
  }, []);

  if (!s.ready) return <div className="splash"><Art n="header" /><p>Opening today’s reading</p></div>;
  if (!ready() || (s.offline && !schedule())) return <main className="page page--narrow"><Art n="sprig" /><h1>No connection</h1><p>We could not reach your group. Check your internet, then try again.</p><Button act={start}>Try again</Button></main>;
  if (path === '/reset' || (!s.me && !s.offline)) return <><Auth path={path} /><Toast /></>;

  const m = path.match(/^\/day\/(\d+)$/), tab = m ? '/' : path === '/admin' ? '/profile' : path;
  let page;
  if (path === '/plan') page = <PlanPage />;
  else if (m) page = <DayPage key={m[1]} day={clampDay(+m[1])} />;
  else if (!s.offline && path === '/community') page = <CommunityPage />;
  else if (!s.offline && path === '/progress') page = <ProgressPage />;
  else if (!s.offline && path === '/profile') page = <ProfilePage />;
  else if (!s.offline && path === '/admin' && s.me!.role === 'admin') page = <AdminPage />;
  else if (todayNumber() > DAYS) page = <Celebrate />;
  else { const today = clampDay(todayNumber()); page = <DayPage key={today} day={today} />; }
  return <>
    <main className="page">{s.offline && <p className="note">You are offline. Readings you opened before still work. Comments and check marks come back when you reconnect.</p>}{page}</main>
    <nav className="tabs" aria-label="Main">{TABS.map(([to, label, icon]) => <Link key={to} to={to} aria-current={tab === to ? 'page' : undefined}><Icon n={icon} size={24} /><span>{label}</span></Link>)}</nav>
    <Toast />
  </>;
}
const Toast = () => <div className="toastbox" role="status" aria-live="polite">{store.toast && <p className={'toast' + (store.toast.bad ? ' toast--bad' : '')}>{store.toast.text}</p>}</div>;

async function start() {
  try { if (!ready()) await loadPlan(); } catch { store.ready = true; notify(); return; }
  await refresh();
  if (store.me && ['/join', '/setup', '/signin', '/group'].includes(location.pathname)) go(location.pathname === '/group' ? '/community' : '/', true);
}
createRoot(document.getElementById('app')!).render(<App />);
start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
