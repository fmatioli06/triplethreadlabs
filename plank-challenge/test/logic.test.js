import test from 'node:test';
import assert from 'node:assert/strict';
import { WEEK_ONE, addDays, canSave, clock, dayOf, isDay, summarize, weekIndex, weekStart } from '../public/logic.js';

const fill = (week, days, seconds = 180) =>
  Object.fromEntries(Array.from({ length: days }, (_, i) => [addDays(WEEK_ONE, week * 7 + i), seconds]));

test('days roll over at Eastern midnight, in winter and summer', () => {
  assert.equal(dayOf(Date.parse('2027-01-05T04:59:59Z')), '2027-01-04');
  assert.equal(dayOf(Date.parse('2027-01-05T05:00:00Z')), '2027-01-05');
  assert.equal(dayOf(Date.parse('2027-07-05T03:59:59Z')), '2027-07-04');
  assert.equal(dayOf(Date.parse('2027-07-05T04:00:00Z')), '2027-07-05');
});

test('weeks run Monday to Sunday across daylight saving', () => {
  assert.equal(weekStart('2027-01-01'), '2026-12-28');
  assert.equal(weekStart('2027-03-14'), '2027-03-08');
  assert.equal(weekStart('2027-03-15'), '2027-03-15');
  assert.equal(weekIndex('2027-01-03'), -1);
  assert.equal(weekIndex('2027-01-04'), 0);
  assert.equal(weekIndex('2028-01-02'), 51);
  assert.equal(weekIndex('2028-01-03'), 52);
});

test('isDay rejects dates that do not exist', () => {
  assert.ok(isDay('2027-02-28'));
  for (const bad of ['2027-02-30', '2027-13-01', 'x', null, 5]) assert.equal(isDay(bad), false);
});

test('a day can only be saved during its own week, but may arrive late', () => {
  const sunday = Date.parse('2027-01-10T20:00:00Z');
  const monday = Date.parse('2027-01-11T20:00:00Z');
  assert.ok(canSave('2027-01-04', sunday, sunday));
  assert.equal(canSave('2027-01-10', monday, monday), false, 'last week is locked');
  assert.ok(canSave('2027-01-10', sunday, monday), 'saved offline Sunday, sent Monday');
  assert.equal(canSave('2027-01-11', sunday, sunday), false, 'no future days');
  assert.equal(canSave('2027-01-10', sunday, sunday + 15 * 86400000), false);
  const firstFriday = Date.parse('2027-01-01T20:00:00Z');
  assert.ok(canSave('2027-01-01', firstFriday, firstFriday));
  assert.equal(canSave('2026-12-31', firstFriday, firstFriday), false, 'before the challenge');
});

test('a week needs five days of at least 3:00', () => {
  const at = '2027-01-11';
  assert.equal(summarize(fill(0, 5), at).weeks[0].status, 'hit');
  assert.equal(summarize(fill(0, 4), at).weeks[0].status, 'missed');
  assert.equal(summarize(fill(0, 7, 179), at).weeks[0].status, 'missed');
});

test('an unfinished week keeps the streak; a missed one resets it', () => {
  assert.equal(summarize({ ...fill(0, 5), ...fill(1, 5) }, '2027-01-19').streak, 2);
  assert.equal(summarize({ ...fill(0, 5), ...fill(1, 4) }, '2027-01-19').streak, 0);
  assert.equal(summarize({ ...fill(0, 5), ...fill(1, 5) }, '2027-01-15').streak, 2);
});

test('starter week time counts, but it is never a missed week', () => {
  const sum = summarize({ '2026-12-31': 180, '2027-01-01': 180 }, '2027-01-04');
  assert.equal(sum.seconds, 180);
  assert.equal(sum.weeks.length, 52);
  assert.ok(!sum.weeks.some((w) => w.status === 'missed'));
  const later = { '2027-01-01': 180, ...fill(0, 5) };
  assert.equal(summarize(later, '2027-01-12').streak, 1);
});

test('days left includes today until today is done', () => {
  assert.deepEqual((({ need, daysLeft }) => [need, daysLeft])(summarize({}, '2027-01-06')), [5, 5]);
  assert.deepEqual((({ need, daysLeft }) => [need, daysLeft])(summarize({ '2027-01-06': 200 }, '2027-01-06')), [4, 4]);
});

test('clock', () => assert.deepEqual([0, 9, 180].map(clock), ['0:00', '0:09', '3:00']));
