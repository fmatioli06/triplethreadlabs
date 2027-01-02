import test from 'node:test';
import assert from 'node:assert/strict';
import { START_DAY, addDays, canSave, clock, dayOf, isDay, summarize, weekIndex, weekStart } from '../public/logic.js';

const fill = (week, days, seconds = 180) =>
  Object.fromEntries(Array.from({ length: days }, (_, i) => [addDays(START_DAY, week * 7 + i), seconds]));

test('days roll over at Eastern midnight, in winter and summer', () => {
  assert.equal(dayOf(Date.parse('2027-01-05T04:59:59Z')), '2027-01-04');
  assert.equal(dayOf(Date.parse('2027-01-05T05:00:00Z')), '2027-01-05');
  assert.equal(dayOf(Date.parse('2027-07-05T03:59:59Z')), '2027-07-04');
  assert.equal(dayOf(Date.parse('2027-07-05T04:00:00Z')), '2027-07-05');
});

test('weeks run Friday to Thursday across daylight saving', () => {
  assert.equal(weekStart('2027-01-01'), '2027-01-01');
  assert.equal(weekStart('2027-01-07'), '2027-01-01');
  assert.equal(weekStart('2027-01-08'), '2027-01-08');
  assert.equal(weekStart('2027-03-14'), '2027-03-12');
  assert.equal(weekIndex('2027-01-01'), 0);
  assert.equal(weekIndex('2027-12-30'), 51);
  assert.equal(weekIndex('2027-12-31'), 52);
});

test('isDay rejects dates that do not exist', () => {
  assert.ok(isDay('2027-02-28'));
  for (const bad of ['2027-02-30', '2027-13-01', 'x', null, 5]) assert.equal(isDay(bad), false);
});

test('a day can only be saved during its own week, but may arrive late', () => {
  const thursday = Date.parse('2027-01-07T20:00:00Z');
  const friday = Date.parse('2027-01-08T20:00:00Z');
  assert.ok(canSave('2027-01-01', thursday, thursday));
  assert.equal(canSave('2027-01-07', friday, friday), false, 'last week is locked');
  assert.ok(canSave('2027-01-07', thursday, friday), 'saved offline Thursday, sent Friday');
  assert.equal(canSave('2027-01-08', thursday, thursday), false, 'no future days');
  assert.equal(canSave('2027-01-07', thursday, thursday + 15 * 86400000), false);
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
  assert.equal(summarize({ ...fill(0, 5), ...fill(1, 5) }, '2027-01-13').streak, 2);
});

test('day 1 counts, and the day before does not', () => {
  const sum = summarize({ '2026-12-31': 180, '2027-01-01': 180 }, '2027-01-01');
  assert.equal(sum.seconds, 180);
  assert.equal(sum.done, 1);
});

test('days left includes today until today is done', () => {
  assert.deepEqual((({ need, daysLeft }) => [need, daysLeft])(summarize({}, '2027-01-03')), [5, 5]);
  assert.deepEqual((({ need, daysLeft }) => [need, daysLeft])(summarize({ '2027-01-03': 200 }, '2027-01-03')), [4, 4]);
});

test('clock', () => assert.deepEqual([0, 9, 180].map(clock), ['0:00', '0:09', '3:00']));
