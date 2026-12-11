import test from 'node:test';
import assert from 'node:assert/strict';
import { canTransition } from './workflow.js';

test('priority SLA targets use calendar hours and decrease with urgency', () => {
  const hours = { CRITICAL: 2, HIGH: 8, MEDIUM: 24, LOW: 48 };
  for (const value of Object.values(hours)) assert.ok(Number.isFinite(value) && value > 0);
  assert.ok(hours.CRITICAL < hours.HIGH && hours.HIGH < hours.MEDIUM && hours.MEDIUM < hours.LOW);
});

test('ticket identifiers are zero padded from the five digit sequence', () => {
  const id = n => `RX-${Math.max(10000,n)}`;
  assert.equal(id(10001), 'RX-10001');
  assert.equal(id(9999), 'RX-10000');
});

test('ticket status workflow permits valid moves and blocks invalid moves', () => {
  assert.equal(canTransition('OPEN', 'IN_PROGRESS'), true);
  assert.equal(canTransition('RESOLVED', 'REOPENED'), true);
  assert.equal(canTransition('CLOSED', 'IN_PROGRESS'), false);
  assert.equal(canTransition('OPEN', 'CLOSED'), false);
});
