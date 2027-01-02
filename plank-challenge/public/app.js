import {
  DAYS_PER_WEEK, GOAL_SECONDS, FIRST_DAY, MAX_HOLD_SECONDS, WEEKS, WEEK_ONE,
  addDays, clock, dayOf, summarize, weekIndex, weekStart,
} from './logic.js';

const $ = (id) => document.getElementById(id);
const token = location.pathname.match(/^\/u\/([\w-]+)$/)?.[1];

const GET_SET_MS = 5000;    // time to get into position after tapping Start
const LONG_HOLD = 300;      // longer than this, check the timer wasn't forgotten

// Saved on the phone. Keys include part of the link so two links in one browser stay apart.
const key = (name) => `plank_${name}_v1_${(token || '').slice(0, 8)}`;
const load = (name) => { try { return JSON.parse(localStorage.getItem(key(name))); } catch { return null; } };
const store = (name, value) => {
  if (value === null) localStorage.removeItem(key(name));
  else localStorage.setItem(key(name), JSON.stringify(value));
};

let state = load('state');       // last copy from the server
let queue = load('queue') || []; // holds not yet on the server
let startAt = load('timer');     // ms when the running hold begins, or null
let online = true;
let linkBroken = false;

/* ---------- small helpers ---------- */

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('toast--on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('toast--on'), 3500);
}

function tank(className, person, progress, build) {
  const full = el('div', 'tank__layer tank__layer--full', ...build());
  full.setAttribute('aria-hidden', 'true');
  const node = el('div', `tank ${className}`, el('div', 'tank__layer', ...build()), full);
  node.style.setProperty('--c', person.color);
  node.style.setProperty('--ink', person.ink);
  node.style.setProperty('--p', Math.min(1, progress));
  return node;
}

const longDate = (day) => new Date(`${day}T12:00:00Z`)
  .toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
const shortDate = (day) => new Date(`${day}T12:00:00Z`)
  .toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const weekday = (day) => new Date(`${day}T12:00:00Z`)
  .toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/* ---------- data ---------- */

/** Server data plus anything still waiting on this phone, with me first. */
function people() {
  return state.people.map((p) => {
    const totals = { ...p.totals };
    if (p.id === state.me) for (const h of queue) totals[h.day] = (totals[h.day] || 0) + h.seconds;
    return { ...p, totals, isMe: p.id === state.me };
  }).sort((a, b) => b.isMe - a.isMe);
}
const todayTotal = () => people()[0].totals[dayOf(Date.now())] || 0;

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options, signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error), { status: res.status });
  return body;
}

// One request at a time, in order, so an old answer can't overwrite a newer one.
let chain = Promise.resolve();
const inOrder = (task) => (chain = chain.then(task, task));

function sync() {
  return inOrder(async () => {
    try {
      let sent = false;
      while (queue.length) {
        const hold = queue[0];
        try {
          state = await api('/api/holds', { method: 'POST', body: JSON.stringify(hold) });
          sent = true;
        } catch (error) {
          // The server will never take this one, so don't let it block the rest.
          if (error.status !== 400 && error.status !== 409) throw error;
          toast(`Plank not saved. ${error.message}`);
        }
        queue = queue.filter((h) => h.id !== hold.id);
        store('queue', queue);
      }
      if (!sent) state = await api('/api/state');
      online = true;
      linkBroken = false;
      store('state', state);
    } catch (error) {
      online = false;
      linkBroken = error.status === 401;
    } finally {
      render();
    }
  });
}

function saveHold(day, seconds, { savedAt = Date.now(), byHand = false } = {}) {
  const wasDone = (people()[0].totals[day] || 0) >= GOAL_SECONDS;
  queue = [...queue, { id: crypto.randomUUID(), day, seconds, savedAt, byHand }];
  store('queue', queue);
  const isDone = (people()[0].totals[day] || 0) >= GOAL_SECONDS;
  toast(isDone && !wasDone ? `${clock(seconds)} saved. Day done.` : `${clock(seconds)} saved.`);
  render();
  sync();
}

/** For planks done without the timer: log whatever is left to reach 3:00 today. */
function markDone() {
  const left = GOAL_SECONDS - todayTotal();
  if (left > 0) saveHold(dayOf(Date.now()), left, { byHand: true });
}

function deleteHold(hold) {
  if (!confirm(`Delete your ${clock(hold.seconds)} plank?`)) return;
  inOrder(async () => {
    try {
      // Ask the server even for a waiting hold: it may have arrived without us hearing back.
      state = await api(`/api/holds/${hold.id}`, { method: 'DELETE' });
      queue = queue.filter((h) => h.id !== hold.id);
      store('queue', queue);
      store('state', state);
      toast('Plank deleted.');
    } catch {
      toast('You need a connection to delete a plank. Try again when you have signal.');
    } finally {
      render();
    }
  });
}

/* ---------- screens ---------- */

function weekLine(sum, week) {
  if (week < 0 || week >= WEEKS) return `${plural(sum.done, 'day')} done`; // no 5-day target
  if (sum.need === 0) return 'Week done';
  if (sum.need > sum.daysLeft) return `${sum.done} of ${DAYS_PER_WEEK}, out of days`;
  if (sum.need === sum.daysLeft) return `${sum.done} of ${DAYS_PER_WEEK}, no days to spare`;
  return `${sum.done} of ${DAYS_PER_WEEK}, ${plural(sum.daysLeft, 'day')} left`;
}

function renderLanes(list, today) {
  $('lanes').replaceChildren(...list.map((p) => {
    const total = p.totals[today] || 0;
    const left = Math.max(0, GOAL_SECONDS - total);
    return tank('lane', p, total / GOAL_SECONDS, () => [
      el('span', 'lane__name', p.name),
      el('span', 'lane__time', left ? clock(left) : 'Done'),
      el('span', 'lane__note', left ? 'left today' : `${clock(total)} today`),
    ]);
  }));
}

function renderWeek(list, sums, today) {
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart(today), i));
  const table = el('table', 'week');
  const days = week.map((day) => {
    const th = el('th', day === today ? 'week__today' : '', weekday(day));
    th.scope = 'col';
    return th;
  });
  table.append(el('thead', '', el('tr', '', ...days)));
  list.forEach((p, n) => {
    const head = el('th', '', el('div', 'week__who', el('strong', '', p.name), weekLine(sums[n], weekIndex(today))));
    head.colSpan = 7;
    const cells = week.map((day) => {
      const total = p.totals[day] || 0;
      const done = total >= GOAL_SECONDS;
      const cell = tank(`cell${done ? ' cell--done' : ''}${day === today ? ' cell--today' : ''}`, p,
        total / GOAL_SECONDS, () => [done ? '✓' : total ? clock(total) : '']);
      const td = el('td', 'week__cell', cell);
      td.setAttribute('aria-label', `${weekday(day)}: ${done ? 'done' : total ? `${clock(total)} so far` : 'nothing yet'}`);
      return td;
    });
    table.append(el('tbody', '', el('tr', '', head), el('tr', '', ...cells)));
  });
  $('week').replaceChildren(table);
}

/** Both people's planks, so either of you can see what was timed and what was typed in. */
function renderHolds(list, today) {
  const waiting = new Set(queue.map((h) => h.id));
  const holds = [...state.holds.filter((h) => !waiting.has(h.id)), ...queue.map((h) => ({ ...h, personId: state.me }))]
    .filter((h) => h.day >= weekStart(today))
    .sort((a, b) => b.day.localeCompare(a.day) || b.savedAt - a.savedAt);
  if (!holds.length) {
    $('holds').replaceChildren(el('li', 'holds__empty', 'Nothing yet. Start the timer to log the first one.'));
    return;
  }
  $('holds').replaceChildren(...holds.map((h) => {
    const person = list.find((p) => p.id === h.personId) || list[0];
    const about = el('span', 'holds__about', `${person.name}, ${h.day === today ? 'today' : longDate(h.day)}`);
    const notes = [h.byHand && 'Added by hand', waiting.has(h.id) && 'Waiting to send'].filter(Boolean);
    if (notes.length) about.append(el('span', 'holds__note', notes.join('. ')));
    const item = el('li', '', el('span', 'holds__time', clock(h.seconds)), about);
    item.style.setProperty('--c', person.color);
    if (person.isMe) {
      const remove = el('button', 'holds__delete', 'Delete');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Delete ${clock(h.seconds)} plank from ${longDate(h.day)}`);
      remove.addEventListener('click', () => deleteHold(h));
      item.append(remove);
    }
    return item;
  }));
}

function renderYear(list, sums) {
  const marks = { hit: '✓', missed: '✕', future: '' };
  $('year').replaceChildren(...list.map((p, n) => {
    const sum = sums[n];
    const facts = el('p', 'person__facts', el('b', '', plural(sum.hit, 'week')), ' hit, ',
      el('b', '', `${sum.streak}`), ' in a row. ',
      el('b', '', `${Math.floor(sum.seconds / 3600)}h ${Math.floor((sum.seconds % 3600) / 60)}m`), ' planked.');
    const quarters = [0, 13, 26, 39].map((from) => el('div', 'quarter',
      el('span', 'quarter__label', shortDate(addDays(WEEK_ONE, from * 7))),
      ...sum.weeks.slice(from, from + 13).map((w, i) => {
        const mark = el('span', `mark mark--${w.status}`, w.status === 'current' ? `${w.done}` : marks[w.status]);
        mark.setAttribute('role', 'img');
        mark.setAttribute('aria-label', `Week ${from + i + 1}: ${w.status === 'future' ? 'not started' : `${w.status}, ${plural(w.done, 'day')}`}`);
        return mark;
      })));
    const section = el('section', 'person', el('h2', 'person__name', p.name), facts, ...quarters);
    section.style.setProperty('--c', p.color);
    section.style.setProperty('--ink', p.ink);
    return section;
  }), el('p', 'legend', 'Each box is one week. ✓ is 5 days done, ✕ is missed, and a number is days done so far.'));
}

function render() {
  const gateText = !token ? 'Open the private link you were sent to see your challenge.'
    : linkBroken ? 'This link doesn’t work. Check that you copied all of it.'
      : !state ? (online ? 'Loading your challenge…' : 'Can’t reach the challenge. Check your connection and it will load by itself.') : '';
  $('gate').textContent = gateText;
  $('gate').hidden = !gateText;
  $('app').hidden = $('nav').hidden = Boolean(gateText);
  if (gateText) return;

  const today = dayOf(Date.now());
  const list = people();
  const sums = list.map((p) => summarize(p.totals, today));
  const week = weekIndex(today);
  document.documentElement.style.setProperty('--me', list[0].color);
  document.documentElement.style.setProperty('--me-ink', list[0].ink);

  $('weekTitle').textContent = week < 0 ? 'Starter week' : week >= WEEKS ? 'Challenge finished' : `Week ${week + 1} of ${WEEKS}`;
  $('status').textContent = queue.length ? `${plural(queue.length, 'plank')} waiting to send` : online ? '' : 'Offline';
  const total = list[0].totals[today] || 0;
  $('start').textContent = total >= GOAL_SECONDS ? 'Plank some more' : total ? 'Keep going' : 'Start plank';
  $('markDone').hidden = total >= GOAL_SECONDS;
  renderLanes(list, today);
  renderWeek(list, sums, today);
  renderHolds(list, today);
  renderYear(list, sums);
}

/* ---------- timer ---------- */

let audio;
function beep(frequency, length) {
  if (audio?.state !== 'running') return;
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.frequency.value = frequency;
  volume.gain.setValueAtTime(0.3, audio.currentTime);
  volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + length);
  tone.connect(volume).connect(audio.destination);
  tone.start();
  tone.stop(audio.currentTime + length);
}

let wakeLock;
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* the timer still works without it */ }
  if (startAt === null) wakeLock?.release();
}

let frame;
let drawn = '';
let previous = null; // elapsed seconds at the last draw, for spotting the beep moments
let banked = 0;      // seconds already done that day when this hold began

function drawTimer() {
  if (startAt === null) return;
  const elapsed = (Date.now() - startAt) / 1000;
  const left = GOAL_SECONDS - banked;
  const needed = Math.max(0, left);
  if (previous !== null) {
    if (previous < 0 && elapsed >= 0) beep(880, 0.4);
    if (needed && previous < needed && elapsed >= needed) { beep(660, 0.3); setTimeout(() => beep(990, 0.7), 250); }
  }
  previous = elapsed;

  const ready = elapsed < 0;
  const done = elapsed >= needed;
  const time = ready ? `${Math.ceil(-elapsed)}` : done ? clock(elapsed) : clock(Math.ceil(needed - elapsed));
  const label = ready ? 'Get set' : done ? 'Day done. This hold:' : 'left today';
  const stop = ready ? 'Tap to cancel' : 'Tap anywhere to stop';
  if (time + label !== drawn) {
    drawn = time + label;
    $('timer').replaceChildren(tank('', people()[0], 0, () => [
      el('span', 'timer__label', label), el('span', 'timer__time', time), el('span', 'timer__stop', stop)]));
  }
  const progress = (banked + Math.max(0, elapsed)) / GOAL_SECONDS;
  $('timer').firstChild.style.setProperty('--p', Math.min(1, progress));
  frame = requestAnimationFrame(drawTimer);
}

function showTimer() {
  banked = people()[0].totals[dayOf(startAt)] || 0;
  drawn = '';
  previous = null;
  $('timer').hidden = false;
  document.body.style.overflow = 'hidden';
  $('timer').focus({ preventScroll: true });
  keepAwake();
  cancelAnimationFrame(frame);
  drawTimer();
}

function startTimer() {
  audio ||= new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
  startAt = Date.now() + GET_SET_MS;
  store('timer', startAt);
  showTimer();
}

function stopTimer() {
  const began = startAt;
  const sinceTap = Date.now() - began + GET_SET_MS;
  if (began === null || sinceTap < 600) return; // ignore a double tap on Start
  const seconds = Math.floor((Date.now() - began) / 1000);
  const finish = () => {
    startAt = null;
    store('timer', null);
  };
  cancelAnimationFrame(frame);
  $('timer').hidden = true;
  document.body.style.overflow = '';
  wakeLock?.release();
  $('start').focus({ preventScroll: true });

  if (seconds > LONG_HOLD) {
    // Keep the start time until they answer, so closing the app here loses nothing.
    openSheet({
      title: 'Was that really one plank?',
      text: `The timer ran for ${seconds >= 3600 ? 'over an hour' : clock(seconds)}. Enter how long you actually held it.`,
      began, seconds: Math.max(0, GOAL_SECONDS - banked) || 60, cancel: 'Throw it away', done: finish,
    });
    return;
  }
  finish();
  if (seconds < 1) { if (seconds >= 0) toast('Too short to count.'); return; }
  saveHold(dayOf(began), seconds, { savedAt: began });
}

/* ---------- add / confirm sheet ---------- */

let sheetDone = null;
let sheetBegan = null; // set when confirming a timer hold; it belongs to the day it began

function openSheet({ title, text = '', began = null, seconds = null, cancel, done = null }) {
  sheetDone = done;
  sheetBegan = began;
  $('sheetTitle').textContent = title;
  $('sheetText').textContent = text;
  $('sheetText').hidden = !text;
  $('sheetError').textContent = '';
  $('sheetCancel').textContent = cancel;
  $('dayField').hidden = began !== null;
  const today = dayOf(Date.now());
  const options = [];
  for (let d = today; d >= weekStart(today) && d >= FIRST_DAY; d = addDays(d, -1)) {
    options.push(new Option(d === today ? 'Today' : longDate(d), d));
  }
  $('day').replaceChildren(...options);
  $('minutes').value = seconds === null ? '' : Math.floor(seconds / 60);
  $('seconds').value = seconds === null ? '' : seconds % 60;
  $('sheet').showModal();
}

/** Seconds entered, or null with the reason shown. */
function readSheet() {
  const minutes = Number($('minutes').value || 0);
  const secs = Number($('seconds').value || 0);
  const total = minutes * 60 + secs;
  let error = '';
  if (![minutes, secs].every((n) => Number.isInteger(n) && n >= 0)) error = 'Use whole numbers, like 1 minute 30 seconds.';
  else if (secs > 59) error = 'Seconds go up to 59. Put the rest in minutes.';
  else if (total < 1) error = 'Enter how long you held it.';
  else if (total > MAX_HOLD_SECONDS) error = 'A plank can be up to 60 minutes.';
  $('sheetError').textContent = error;
  return error ? null : total;
}

function closeSheet() {
  sheetDone?.();
  sheetDone = null;
  $('sheet').close();
}

function saveSheet() {
  const seconds = readSheet();
  if (seconds === null) return;
  const began = sheetBegan;
  closeSheet();
  if (began === null) saveHold($('day').value, seconds, { byHand: true });
  else saveHold(dayOf(began), seconds, { savedAt: began, byHand: true });
}

/* ---------- export ---------- */

function exportCsv() {
  const list = people();
  const days = [...new Set(list.flatMap((p) => Object.keys(p.totals)))].sort();
  const rows = [['Day', ...list.map((p) => `${p.name} (seconds)`)], ...days.map((d) => [d, ...list.map((p) => p.totals[d] || 0)])];
  const link = el('a');
  link.href = URL.createObjectURL(new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' }));
  link.download = 'plank-challenge.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

/* ---------- start up ---------- */

function init() {
  render();
  if (!token) return;
  const manifest = el('link');
  manifest.rel = 'manifest';
  manifest.href = `/u/${token}/manifest.webmanifest`;
  document.head.append(manifest);
  navigator.serviceWorker?.register('/sw.js').catch(() => {});

  $('start').addEventListener('click', startTimer);
  $('timer').addEventListener('click', stopTimer);
  $('markDone').addEventListener('click', markDone);
  $('add').addEventListener('click', () => openSheet({ title: 'Add a plank', cancel: 'Cancel' }));
  $('sheetSave').addEventListener('click', saveSheet);
  $('sheetCancel').addEventListener('click', closeSheet);
  $('sheet').addEventListener('cancel', (e) => { if (sheetDone) e.preventDefault(); }); // must choose
  $('seconds').addEventListener('blur', () => { if ($('seconds').value) readSheet(); });
  $('export').addEventListener('click', exportCsv);
  $('nav').addEventListener('click', (e) => {
    const view = e.target.dataset.view;
    if (!view) return;
    for (const item of $('nav').children) {
      if (item.dataset.view === view) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    }
    $('viewToday').hidden = view !== 'Today';
    $('viewYear').hidden = view !== 'Year';
    scrollTo(0, 0);
  });

  // Someone reopened the app mid-plank: pick the timer back up.
  if (startAt !== null && state) showTimer();

  const refresh = () => { if (!document.hidden) sync(); };
  document.addEventListener('visibilitychange', () => {
    refresh();
    if (!document.hidden && startAt !== null) keepAwake();
  });
  addEventListener('online', refresh);
  setInterval(refresh, 30000);
  sync();
}

init();
