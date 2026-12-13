import { Ticket, TicketHistory, User } from '../models.js';
import { notifyUser, notifyUsers } from '../services/notificationService.js';

const activeStatuses = { $nin: ['RESOLVED','CLOSED'] };

async function recipientsFor(ticket) {
  if (ticket.assignee) return [ticket.customer, ticket.assignee];
  const agents = await User.find({ role: 'AGENT', active: true }).select('_id');
  return [ticket.customer, ...agents.map(agent => agent._id)];
}

export async function checkSlaDeadlines(io, now = new Date()) {
  const warnUntil = new Date(now.getTime() + 30 * 60 * 1000);
  const firstResponseWarnings = await Ticket.find({ status: activeStatuses, firstResponseAt: null, firstResponseDueAt: { $type: 'date', $gt: now, $lte: warnUntil }, $or: [{ firstResponseWarnedAt: null }, { firstResponseWarnedAt: { $exists: false } }] }).select('ticketId customer assignee');
  let responseWarningsSent = 0;
  for (const ticket of firstResponseWarnings) {
    const result = await Ticket.updateOne({ _id: ticket._id, status: activeStatuses, firstResponseAt: null, $or: [{ firstResponseWarnedAt: null }, { firstResponseWarnedAt: { $exists: false } }] }, { $set: { firstResponseWarnedAt: now } });
    if (!result.modifiedCount) continue;
    responseWarningsSent++;
    await notifyUsers(io, await recipientsFor(ticket), { type: 'FIRST_RESPONSE_WARNING', text: `Ticket ${ticket.ticketId} needs a first response within 30 minutes`, ticketId: ticket.ticketId });
  }

  const firstResponseOverdue = await Ticket.find({ status: activeStatuses, firstResponseAt: null, firstResponseDueAt: { $type: 'date', $lte: now }, $or: [{ firstResponseBreachedAt: null }, { firstResponseBreachedAt: { $exists: false } }] }).select('ticketId customer assignee status firstResponseDueAt');
  let responseBreaches = 0;
  for (const ticket of firstResponseOverdue) {
    const result = await Ticket.updateOne({ _id: ticket._id, status: activeStatuses, firstResponseAt: null, $or: [{ firstResponseBreachedAt: null }, { firstResponseBreachedAt: { $exists: false } }] }, { $set: { firstResponseBreachedAt: now, status: 'ESCALATED' } });
    if (!result.modifiedCount) continue;
    responseBreaches++;
    await TicketHistory.create({ ticketId: ticket.ticketId, action: 'FIRST_RESPONSE_SLA_BREACHED', details: { deadline: ticket.firstResponseDueAt } });
    await notifyUsers(io, await recipientsFor(ticket), { type: 'FIRST_RESPONSE_BREACH', text: `Ticket ${ticket.ticketId} missed its first response deadline and was escalated`, ticketId: ticket.ticketId });
  }

  const warnings = await Ticket.find({ status: activeStatuses, slaDeadline: { $type: 'date', $gt: now, $lte: warnUntil }, $or: [{ slaWarnedAt: null }, { slaWarnedAt: { $exists: false } }] }).select('ticketId title customer assignee');
  let warningsSent = 0;
  for (const ticket of warnings) {
    const result = await Ticket.updateOne({ _id: ticket._id, $or: [{ slaWarnedAt: null }, { slaWarnedAt: { $exists: false } }] }, { $set: { slaWarnedAt: now } });
    if (!result.modifiedCount) continue;
    warningsSent++;
    await notifyUsers(io, await recipientsFor(ticket), { type: 'SLA_WARNING', text: `Ticket ${ticket.ticketId} is due within 30 minutes`, ticketId: ticket.ticketId });
  }

  const overdue = await Ticket.find({ status: activeStatuses, slaDeadline: { $type: 'date', $lte: now }, $or: [{ slaBreachedAt: null }, { slaBreachedAt: { $exists: false } }] }).select('ticketId title customer assignee status slaDeadline');
  let resolutionBreaches = 0;
  for (const ticket of overdue) {
    const result = await Ticket.updateOne({ _id: ticket._id, status: { $nin: ['RESOLVED','CLOSED'] }, $or: [{ slaBreachedAt: null }, { slaBreachedAt: { $exists: false } }] }, { $set: { slaBreachedAt: now, status: 'ESCALATED' } });
    if (!result.modifiedCount) continue;
    resolutionBreaches++;
    await TicketHistory.create({ ticketId: ticket.ticketId, action: 'SLA_BREACHED', details: { deadline: ticket.slaDeadline } });
    await notifyUsers(io, await recipientsFor(ticket), { type: 'SLA_BREACH', text: `Ticket ${ticket.ticketId} missed its resolution deadline and was escalated`, ticketId: ticket.ticketId });
  }
  return { firstResponseWarnings: responseWarningsSent, firstResponseBreaches: responseBreaches, warnings: warningsSent, overdue: resolutionBreaches };
}

export function startSlaMonitor(io, intervalMs = 60_000) {
  checkSlaDeadlines(io).catch(error => console.error('SLA monitor failed:', error.message));
  const timer = setInterval(() => checkSlaDeadlines(io).catch(error => console.error('SLA monitor failed:', error.message)), intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
