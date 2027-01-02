// Challenge rules. Shared by the phone app and the server so they always agree.
export const TIME_ZONE = 'America/New_York';
export const FIRST_DAY = '2027-01-01'; // a Friday: a short starter week, never marked missed
export const WEEK_ONE = '2027-01-04';  // the Monday that week 1 of 52 begins
export const WEEKS = 52;
export const GOAL_SECONDS = 180;
export const DAYS_PER_WEEK = 5;
export const MAX_HOLD_SECONDS = 3600;

const DAY_MS = 86400000;
const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});
const toUtc = (day) => Date.parse(`${day}T00:00:00Z`);

/** Calendar day in Eastern time for a timestamp. */
export const dayOf = (ms) => {
  const part = Object.fromEntries(dayFormat.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return `${part.year}-${part.month}-${part.day}`;
};

// Days are handled as UTC midnights, so daylight saving can't shift them.
export const addDays = (day, n) => new Date(toUtc(day) + n * DAY_MS).toISOString().slice(0, 10);

export const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && !Number.isNaN(toUtc(v)) && addDays(v, 0) === v;

/** 0-51 for the 52 weeks, -1 for the starter week, 52 or more afterwards. */
export const weekIndex = (day) => Math.floor((toUtc(day) - toUtc(WEEK_ONE)) / (7 * DAY_MS));

/** Monday of the week containing `day`. */
export const weekStart = (day) => addDays(WEEK_ONE, weekIndex(day) * 7);

/**
 * A hold can be saved for any day so far in the week it was saved in. Holds saved
 * without signal may arrive up to 14 days late, so we check against the save time.
 */
export const canSave = (day, savedAt, now) => {
  if (savedAt > now + 5 * 60000 || savedAt < now - 14 * DAY_MS) return false;
  const savedDay = dayOf(savedAt);
  return day >= FIRST_DAY && day <= savedDay && weekStart(day) === weekStart(savedDay);
};

export const daysDone = (totals, monday) => {
  let done = 0;
  for (let i = 0; i < 7; i++) if ((totals[addDays(monday, i)] || 0) >= GOAL_SECONDS) done++;
  return done;
};

/** Everything the screens need about one person. `totals` maps day to seconds. */
export const summarize = (totals, today) => {
  const current = weekIndex(today);
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const done = daysDone(totals, addDays(WEEK_ONE, i * 7));
    const status = done >= DAYS_PER_WEEK ? 'hit' : i < current ? 'missed' : i === current ? 'current' : 'future';
    return { done, status };
  });
  // An unfinished current week doesn't break the streak; a missed one does.
  let streak = 0;
  for (let i = Math.min(current, WEEKS - 1); i >= 0; i--) {
    if (weeks[i].status === 'hit') streak++;
    else if (weeks[i].status === 'missed') break;
  }
  const lastDay = addDays(WEEK_ONE, WEEKS * 7 - 1);
  const seconds = Object.entries(totals)
    .reduce((sum, [day, s]) => (day >= FIRST_DAY && day <= lastDay ? sum + s : sum), 0);

  const monday = weekStart(today);
  const done = daysDone(totals, monday);
  const todayDone = (totals[today] || 0) >= GOAL_SECONDS;
  const daysLeft = Math.round((toUtc(addDays(monday, 6)) - toUtc(today)) / DAY_MS) + (todayDone ? 0 : 1);
  const need = Math.max(0, DAYS_PER_WEEK - done);
  return { weeks, streak, seconds, hit: weeks.filter((w) => w.status === 'hit').length, done, need, daysLeft };
};

export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
