// Picks up a newly published version without anyone closing the app.
// Looks when someone comes back to the app, and reloads only when there is nothing to lose.
// If they are in the middle of something, it waits until they change pages or next come back.
import { writing } from './lib';

const running = +(document.querySelector<HTMLMetaElement>('meta[name=version]')?.content || 0);
let newest = running;

const busy = () => writing() || !!document.querySelector('dialog[open], iframe, .reading__body') || !!document.activeElement?.matches('input, textarea, select')
  || [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input:not([type=checkbox], [type=radio])')].some(x => x.value);

function apply() {
  // Each version gets one try, so a half-spread release can never cause a reload loop.
  if (newest <= running || busy() || +(sessionStorage.getItem('titw-update') || 0) >= newest) return;
  sessionStorage.setItem('titw-update', String(newest));
  location.reload();
}
async function look() {
  if (document.visibilityState !== 'visible') return;
  try { const r = await fetch('/version.json', { cache: 'no-store' }); if (r.ok) newest = Math.max(newest, +(await r.json()).version || 0); } catch { /* offline: next time */ }
  apply();
}
export function watchForUpdates() {
  if (!running) return;
  document.addEventListener('visibilitychange', look);
  addEventListener('titw:route', () => setTimeout(apply, 60)); // once the new page is on screen
}
