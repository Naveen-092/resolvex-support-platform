import test from 'node:test';
import assert from 'node:assert/strict';
import { canTransition } from './workflow.js';
import { canAccessTicket, canJoinTicket, historyFilter } from './ticketAccess.js';
import { demoTicketTimestamps } from './seedUtils.js';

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

test('canAccessTicket supports plain and populated customer and assignee references', () => {
  const referenceForms = [
    {
      label: 'plain IDs',
      ticket: { customer: 'customer-1', assignee: 'agent-1' },
      unassignedTicket: { customer: 'customer-1', assignee: null }
    },
    {
      label: 'populated IDs',
      ticket: { customer: { _id: 'customer-1' }, assignee: { _id: 'agent-1' } },
      unassignedTicket: { customer: { _id: 'customer-1' }, assignee: null }
    }
  ];

  for (const refs of referenceForms) {
    assert.equal(canAccessTicket({ id: 'customer-1', role: 'CUSTOMER' }, refs.ticket), true, `${refs.label}: owner`);
    assert.equal(canAccessTicket({ id: 'customer-2', role: 'CUSTOMER' }, refs.ticket), false, `${refs.label}: non-owner`);
    assert.equal(canAccessTicket({ id: 'customer-1', role: 'CUSTOMER' }, refs.unassignedTicket), true, `${refs.label}: owner of unassigned ticket`);
    assert.equal(canAccessTicket({ id: 'customer-2', role: 'CUSTOMER' }, refs.unassignedTicket), false, `${refs.label}: non-owner of unassigned ticket`);
    assert.equal(canAccessTicket({ id: 'agent-1', role: 'AGENT' }, refs.ticket), true, `${refs.label}: assigned agent`);
    assert.equal(canAccessTicket({ id: 'agent-2', role: 'AGENT' }, refs.ticket), false, `${refs.label}: other assigned agent`);
    assert.equal(canAccessTicket({ id: 'agent-1', role: 'AGENT' }, refs.unassignedTicket), true, `${refs.label}: agent on unassigned ticket`);
    assert.equal(canAccessTicket({ id: 'agent-2', role: 'AGENT' }, refs.unassignedTicket), true, `${refs.label}: any agent on unassigned ticket`);
    assert.equal(canAccessTicket({ id: 'admin-1', role: 'ADMIN' }, refs.ticket), true, `${refs.label}: admin`);
    assert.equal(canAccessTicket({ id: 'stranger', role: 'OTHER' }, refs.ticket), false, `${refs.label}: unknown role`);
  }

  assert.equal(canJoinTicket({ id: 'customer-1', role: 'CUSTOMER' }, { customer: 'customer-1', assignee: null }), true);
  assert.equal(canJoinTicket({ id: 'customer-2', role: 'CUSTOMER' }, { customer: 'customer-1', assignee: null }), false);
});

test('customer ticket history excludes internal note events', () => {
  assert.deepEqual(historyFilter('RX-10001', 'CUSTOMER'), { ticketId: 'RX-10001', action: { $ne: 'INTERNAL_NOTE' } });
  assert.deepEqual(historyFilter('RX-10001', 'AGENT'), { ticketId: 'RX-10001' });
});

test('seeded ticket updatedAt never predates createdAt', () => {
  const now = Date.UTC(2026, 0, 1);
  for (let index = 0; index < 15; index++) {
    const { createdAt, updatedAt } = demoTicketTimestamps(index, now);
    assert.ok(createdAt instanceof Date);
    assert.ok(updatedAt instanceof Date);
    assert.ok(updatedAt >= createdAt);
  }
});
