import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { User, Ticket, TicketCounter, Notification, TicketHistory, Category, SLAPolicy } from './models.js';
import { canTransition } from './workflow.js';
import { canAccessTicket, historyFilter } from './ticketAccess.js';
import { notifyUser, notifyUsers } from './services/notificationService.js';
import { upload, uploadRoot } from './middleware/uploadMiddleware.js';
import fs from 'node:fs/promises';
import path from 'node:path';

export const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 60 }));

const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const fail = (status, message) => Object.assign(new Error(message), { status });
const labelStatus = value => String(value || '').toLowerCase().replaceAll('_', ' ');
const tokenFor = user => jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '12h' });
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, role: u.role, department: u.department });
const auth = asyncRoute(async (req, _res, next) => {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!token) throw fail(401, 'Sign in to continue');
  try { const claims = jwt.verify(token, process.env.JWT_SECRET); req.user = await User.findById(claims.sub); }
  catch { throw fail(401, 'Your session is invalid or expired'); }
  if (!req.user?.active) throw fail(401, 'This account is inactive');
  next();
});
const roles = (...allowed) => (req, _res, next) => allowed.includes(req.user.role) ? next() : next(fail(403, 'You do not have permission to do that'));
const canSee = (ticket, user) => canAccessTicket(user, ticket);
const escapeRegex = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const defaultSla = { CRITICAL: { firstResponseMinutes: 15, resolutionHours: 2 }, HIGH: { firstResponseMinutes: 60, resolutionHours: 8 }, MEDIUM: { firstResponseMinutes: 240, resolutionHours: 24 }, LOW: { firstResponseMinutes: 480, resolutionHours: 48 } };

app.get('/api/health', (_req, res) => {
  const databaseReady = mongoose.connection.readyState === 1;
  res.status(databaseReady ? 200 : 503).json({ status: databaseReady ? 'ok' : 'degraded', database: databaseReady ? 'connected' : 'unavailable' });
});
app.post('/api/auth/register', asyncRoute(async (req, res) => {
  const input = z.object({ name: z.string().min(2).max(80), email: z.string().email(), password: z.string().min(8).max(100) }).parse(req.body);
  const exists = await User.exists({ email: input.email.toLowerCase() });
  if (exists) throw fail(409, 'An account with this email already exists');
  const user = await User.create({ ...input, password: await bcrypt.hash(input.password, 12), role: 'CUSTOMER' });
  res.status(201).json({ token: tokenFor(user), user: publicUser(user) });
}));
app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const input = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
  const user = await User.findOne({ email: input.email.toLowerCase() }).select('+password');
  if (!user || !user.active || !(await bcrypt.compare(input.password, user.password))) throw fail(401, 'Email or password is incorrect');
  res.json({ token: tokenFor(user), user: publicUser(user) });
}));
app.get('/api/auth/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

app.get('/api/users', auth, roles('ADMIN'), asyncRoute(async (req, res) => {
  const filter = {};
  if (req.query.role && ['CUSTOMER','AGENT','ADMIN'].includes(req.query.role)) filter.role = req.query.role;
  if (req.query.search) { const search = escapeRegex(String(req.query.search).slice(0, 50)); filter.$or = [{ name: new RegExp(search, 'i') }, { email: new RegExp(search, 'i') }]; }
  const users = await User.find(filter).select('name email role department active createdAt').sort({ createdAt: -1 }).limit(100);
  res.json({ users });
}));
app.post('/api/users', auth, roles('ADMIN'), asyncRoute(async (req, res) => {
  const input = z.object({ name: z.string().min(2).max(80), email: z.string().email(), password: z.string().min(8).max(100), role: z.enum(['CUSTOMER','AGENT']), department: z.string().max(80).optional() }).parse(req.body);
  if (await User.exists({ email: input.email.toLowerCase() })) throw fail(409, 'An account with this email already exists');
  const user = await User.create({ ...input, email: input.email.toLowerCase(), password: await bcrypt.hash(input.password, 12) });
  res.status(201).json({ user: publicUser(user) });
}));
app.patch('/api/users/:id', auth, roles('ADMIN'), asyncRoute(async (req, res) => {
  const input = z.object({ name: z.string().min(2).max(80).optional(), email: z.string().email().optional(), role: z.enum(['CUSTOMER','AGENT']).optional(), department: z.string().max(80).optional(), active: z.boolean().optional() }).strict().parse(req.body);
  const user = await User.findById(req.params.id); if (!user) throw fail(404, 'User not found');
  if (user.role === 'ADMIN' && (input.role || input.active === false)) throw fail(409, 'Administrator accounts cannot be demoted or deactivated here');
  if (input.email && input.email.toLowerCase() !== user.email && await User.exists({ email: input.email.toLowerCase() })) throw fail(409, 'An account with this email already exists');
  Object.assign(user, { ...input, ...(input.email ? { email: input.email.toLowerCase() } : {}) }); await user.save();
  await TicketHistory.create({ actor: req.user.id, action: 'ACCOUNT_UPDATED', details: { userId: user.id, changes: input } });
  res.json({ user: publicUser(user) });
}));

app.get('/api/categories', auth, asyncRoute(async (req, res) => {
  const filter = req.user.role === 'ADMIN' && req.query.includeInactive === 'true' ? {} : { active: true };
  res.json({ categories: await Category.find(filter).sort({ name: 1 }) });
}));
app.post('/api/categories', auth, roles('ADMIN'), asyncRoute(async (req, res) => {
  const input = z.object({ name: z.string().trim().min(2).max(60), department: z.string().trim().min(2).max(80).optional() }).parse(req.body);
  const category = await Category.create(input); await TicketHistory.create({ actor: req.user.id, action: 'CATEGORY_CREATED', details: { name: category.name } });
  res.status(201).json({ category });
}));
app.patch('/api/categories/:id', auth, roles('ADMIN'), asyncRoute(async (req, res) => {
  const input = z.object({ name: z.string().trim().min(2).max(60).optional(), department: z.string().trim().min(2).max(80).optional(), active: z.boolean().optional() }).strict().parse(req.body);
  const category = await Category.findByIdAndUpdate(req.params.id, { $set: input }, { returnDocument: 'after', runValidators: true });
  if (!category) throw fail(404, 'Category not found');
  await TicketHistory.create({ actor: req.user.id, action: 'CATEGORY_UPDATED', details: { categoryId: category.id, changes: input } });
  res.json({ category });
}));

app.get('/api/sla-policies', auth, asyncRoute(async (_req, res) => {
  const policies = await SLAPolicy.find().sort({ priority: 1 });
  res.json({ policies: policies.length ? policies : Object.entries(defaultSla).map(([priority, v]) => ({ priority, ...v })) });
}));
app.put('/api/sla-policies', auth, roles('ADMIN'), asyncRoute(async (req, res) => {
  const policies = z.array(z.object({ priority: z.enum(['LOW','MEDIUM','HIGH','CRITICAL']), firstResponseMinutes: z.number().int().min(1).max(10080), resolutionHours: z.number().int().min(1).max(720) })).length(4).parse(req.body.policies);
  if (new Set(policies.map(p => p.priority)).size !== 4) throw fail(400, 'Provide one policy for every priority');
  await Promise.all(policies.map(policy => SLAPolicy.updateOne({ priority: policy.priority }, { $set: policy }, { upsert: true })));
  await TicketHistory.create({ actor: req.user.id, action: 'SLA_POLICIES_UPDATED', details: { priorities: policies.map(p => p.priority) } });
  res.json({ policies: await SLAPolicy.find().sort({ priority: 1 }) });
}));

app.get('/api/tickets', auth, asyncRoute(async (req, res) => {
  const { status, priority, search = '', page = '1', limit = '10' } = req.query;
  const filter = req.user.role === 'CUSTOMER' ? { customer: req.user.id } : {};
  if (req.user.role === 'AGENT') filter.$or = [{ assignee: req.user.id }, { assignee: null }];
  if (status) filter.status = status; if (priority) filter.priority = priority;
  if (search) { const literalSearch = new RegExp(escapeRegex(String(search).slice(0, 50)), 'i'); filter.$and = [{ $or: [{ ticketId: literalSearch }, { title: literalSearch }] }]; }
  const p = Math.max(1, Number(page) || 1), n = Math.min(50, Math.max(1, Number(limit) || 10));
  const [tickets, total] = await Promise.all([Ticket.find(filter).populate('customer', 'name email').populate('assignee', 'name email').sort({ updatedAt: -1 }).skip((p - 1) * n).limit(n), Ticket.countDocuments(filter)]);
  res.json({ tickets: tickets.map(t => serializeTicket(t, req.user)), page: p, pages: Math.ceil(total / n), total });
}));

function serializeTicket(t, user) {
  const out = t.toObject();
  out.messages = out.messages.filter(m => user.role !== 'CUSTOMER' || !m.private);
  return out;
}
const newTicketId = async () => {
  if (!await TicketCounter.exists({ name: 'ticketId' })) {
    const existing = await Ticket.find({ ticketId: /^RX-\d+$/ }).select('ticketId').lean();
    const highest = existing.reduce((max, ticket) => Math.max(max, Number(ticket.ticketId.slice(3)) || 0), 10000);
    try { await TicketCounter.updateOne({ name: 'ticketId' }, { $setOnInsert: { name: 'ticketId', sequence: highest } }, { upsert: true }); }
    catch (error) { if (error.code !== 11000) throw error; }
  }
  const counter = await TicketCounter.findOneAndUpdate({ name: 'ticketId' }, { $inc: { sequence: 1 } }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true });
  return `RX-${counter.sequence}`;
};
app.post('/api/tickets', auth, asyncRoute(async (req, res) => {
  const input = z.object({ title: z.string().min(5).max(120), description: z.string().min(10).max(5000), category: z.string().min(2).max(60), type: z.enum(['CUSTOMER', 'INTERNAL']).optional(), priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional() }).parse(req.body);
  if (req.user.role === 'CUSTOMER' && input.type === 'INTERNAL') throw fail(403, 'Customers cannot create internal requests');
  if (!await Category.exists({ name: input.category, active: true })) throw fail(400, 'Choose an active support category');
  const priority = input.priority || 'MEDIUM';
  const sla = await SLAPolicy.findOne({ priority }) || { ...defaultSla[priority], priority };
  const now = Date.now();
  let ticket;
  for (let i = 0; i < 3; i++) {
    try { ticket = await Ticket.create({ ...input, priority, ticketId: await newTicketId(), customer: req.user.id, firstResponseDueAt: new Date(now + sla.firstResponseMinutes * 60000), slaDeadline: new Date(now + sla.resolutionHours * 3600000) }); break; }
    catch (e) { if (e.code !== 11000 || i === 2) throw e; }
  }
  await TicketHistory.create({ actor: req.user.id, ticketId: ticket.ticketId, action: 'CREATED' });
  const io = req.app.get('io');
  const agents = await User.find({ role: 'AGENT', active: true }).select('_id');
  await notifyUsers(io, agents.map(a => a.id), { type: 'TICKET_CREATED', text: `New ticket ${ticket.ticketId}: ${ticket.title}`, ticketId: ticket.ticketId });
  res.status(201).json({ ticket: serializeTicket(ticket, req.user) });
}));
app.post('/api/tickets/:id/attachments', auth, asyncRoute(async (req, _res, next) => {
  const ticket = await Ticket.findOne({ ticketId: req.params.id });
  if (!ticket) throw fail(404, 'Ticket not found');
  if (!canSee(ticket, req.user)) throw fail(403, 'You cannot attach files to this ticket');
  req.uploadTicket = ticket;
  next();
}), upload.array('files', 5), asyncRoute(async (req, res) => {
  const files = req.files || [];
  if (!files.length) throw fail(400, 'Choose at least one file');
  const ticket = req.uploadTicket;
  try {
    for (const file of files) ticket.attachments.push({ fileName: file.filename, originalName: path.basename(file.originalname).slice(0, 150), mimeType: file.mimetype, size: file.size, uploadedBy: req.user.id });
    await ticket.save();
    await TicketHistory.create({ actor: req.user.id, ticketId: ticket.ticketId, action: 'ATTACHMENT_ADDED', details: { count: files.length } });
    res.status(201).json({ attachments: ticket.attachments.slice(-files.length) });
  } catch (error) {
    await Promise.all(files.map(file => fs.unlink(file.path).catch(() => {})));
    throw error;
  }
}));
app.get('/api/tickets/:id', auth, asyncRoute(async (req, res) => {
  const ticket = await Ticket.findOne({ ticketId: req.params.id }).populate('customer', 'name email').populate('assignee', 'name email').populate('messages.author', 'name role');
  if (!ticket) throw fail(404, 'Ticket not found'); if (!canSee(ticket, req.user)) throw fail(403, 'You cannot view this ticket');
  if (req.user.role === 'AGENT' && ticket.assignee && String(ticket.assignee._id) !== req.user.id) throw fail(403, 'This ticket is assigned to another agent');
  res.json({ ticket: serializeTicket(ticket, req.user) });
}));
app.get('/api/tickets/:id/attachments/:attachmentId', auth, asyncRoute(async (req, res, next) => {
  const ticket = await Ticket.findOne({ ticketId: req.params.id }).select('customer assignee attachments');
  if (!ticket) throw fail(404, 'Ticket not found');
  if (!canSee(ticket, req.user)) throw fail(403, 'You cannot download files from this ticket');
  const attachment = ticket.attachments.id(req.params.attachmentId);
  if (!attachment) throw fail(404, 'Attachment not found');
  res.download(path.join(uploadRoot, attachment.fileName), attachment.originalName, error => {
    if (error && !res.headersSent) next(error);
  });
}));
app.delete('/api/tickets/:id/attachments/:attachmentId', auth, asyncRoute(async (req, res) => {
  const ticket = await Ticket.findOne({ ticketId: req.params.id }).select('ticketId customer assignee attachments');
  if (!ticket) throw fail(404, 'Ticket not found');
  if (!canSee(ticket, req.user)) throw fail(403, 'You cannot remove files from this ticket');
  const attachment = ticket.attachments.id(req.params.attachmentId);
  if (!attachment) throw fail(404, 'Attachment not found');
  if (req.user.role !== 'ADMIN' && String(attachment.uploadedBy) !== req.user.id) throw fail(403, 'Only the uploader or an administrator can remove this file');
  const filePath = path.resolve(uploadRoot, attachment.fileName);
  if (path.dirname(filePath) !== path.resolve(uploadRoot)) throw fail(400, 'Invalid attachment path');
  const originalName = attachment.originalName;
  attachment.deleteOne();
  await ticket.save();
  await TicketHistory.create({ actor: req.user.id, ticketId: ticket.ticketId, action: 'ATTACHMENT_REMOVED', details: { name: originalName } });
  await fs.unlink(filePath).catch(error => { if (error.code !== 'ENOENT') console.error('Could not remove attachment file:', error.message); });
  res.json({ ok: true });
}));

app.patch('/api/tickets/:id', auth, asyncRoute(async (req, res) => {
  const ticket = await Ticket.findOne({ ticketId: req.params.id });
  if (!ticket) throw fail(404, 'Ticket not found'); if (!canSee(ticket, req.user)) throw fail(403, 'You cannot update this ticket');
  const updates = z.object({ status: z.enum(['OPEN','ASSIGNED','IN_PROGRESS','WAITING_FOR_CUSTOMER','ESCALATED','RESOLVED','CLOSED','REOPENED']).optional(), priority: z.enum(['LOW','MEDIUM','HIGH','CRITICAL']).optional(), assignee: z.string().nullable().optional() }).strict().parse(req.body);
  if (req.user.role === 'CUSTOMER') {
    if (Object.keys(updates).some(k => !['status'].includes(k)) || !['CLOSED','REOPENED'].includes(updates.status)) throw fail(403, 'Customers can only close or reopen their ticket');
    if (updates.status === 'CLOSED' && ticket.status !== 'RESOLVED') throw fail(409, 'Only resolved tickets can be closed');
    if (updates.status === 'REOPENED' && !['RESOLVED','CLOSED'].includes(ticket.status)) throw fail(409, 'Only resolved tickets can be reopened');
  }
  if (updates.status && !canTransition(ticket.status, updates.status)) throw fail(409, `Cannot move a ${ticket.status.toLowerCase()} ticket to ${updates.status.toLowerCase()}`);
  if (req.user.role === 'AGENT' && ticket.assignee && String(ticket.assignee) !== req.user.id) throw fail(403, 'This ticket is assigned to another agent');
  const agentClaim = req.user.role === 'AGENT' && !ticket.assignee && updates.assignee === req.user.id;
  if (updates.assignee !== undefined && req.user.role !== 'ADMIN' && !agentClaim) throw fail(403, 'Only administrators can assign tickets');
  if (updates.assignee) { const agent = await User.findOne({ _id: updates.assignee, role: 'AGENT', active: true }); if (!agent) throw fail(400, 'Choose an active agent'); }
  if (updates.status === 'RESOLVED') ticket.resolvedAt = new Date();
  if ((agentClaim || (req.user.role === 'ADMIN' && updates.assignee && ticket.status === 'OPEN')) && !updates.status) updates.status = 'ASSIGNED';
  Object.assign(ticket, updates); await ticket.save();
  const action = updates.status ? `STATUS_${updates.status}` : updates.priority ? `PRIORITY_${updates.priority}` : 'ASSIGNED';
  await TicketHistory.create({ actor: req.user.id, ticketId: ticket.ticketId, action, details: updates });
  const io = req.app.get('io');
  if (updates.assignee) await notifyUser(io, updates.assignee, { type: 'TICKET_ASSIGNED', text: `Ticket ${ticket.ticketId} was assigned to you`, ticketId: ticket.ticketId });
  if (updates.status || updates.priority) await notifyUser(io, ticket.customer, { type: updates.status ? 'STATUS_CHANGED' : 'PRIORITY_CHANGED', text: `Ticket ${ticket.ticketId} ${updates.status ? `status changed to ${labelStatus(updates.status)}` : `priority changed to ${updates.priority}`}`, ticketId: ticket.ticketId });
  res.json({ ticket: serializeTicket(ticket, req.user) });
}));

app.post('/api/tickets/:id/messages', auth, asyncRoute(async (req, res) => {
  const body = z.object({ body: z.string().trim().min(1).max(5000), private: z.boolean().optional() }).parse(req.body);
  const ticket = await Ticket.findOne({ ticketId: req.params.id }); if (!ticket) throw fail(404, 'Ticket not found');
  if (!canSee(ticket, req.user)) throw fail(403, 'You cannot access this conversation');
  if (req.user.role === 'AGENT' && ticket.assignee && String(ticket.assignee) !== req.user.id) throw fail(403, 'This ticket is assigned to another agent');
  if (body.private && req.user.role === 'CUSTOMER') throw fail(403, 'Customers cannot add internal notes');
  ticket.messages.push({ author: req.user.id, body: body.body, private: !!body.private });
  const repliedAt = new Date();
  const firstResponseLate = !ticket.firstResponseAt && req.user.role !== 'CUSTOMER' && !body.private && ticket.firstResponseDueAt && repliedAt > ticket.firstResponseDueAt;
  const firstResponseBreachAlreadyRecorded = Boolean(ticket.firstResponseBreachedAt);
  if (!ticket.firstResponseAt && req.user.role !== 'CUSTOMER' && !body.private) ticket.firstResponseAt = repliedAt;
  if (firstResponseLate && !ticket.firstResponseBreachedAt) ticket.firstResponseBreachedAt = repliedAt;
  if (ticket.status === 'OPEN' && req.user.role !== 'CUSTOMER') ticket.status = 'IN_PROGRESS';
  await ticket.save(); await TicketHistory.create({ actor: req.user.id, ticketId: ticket.ticketId, action: body.private ? 'INTERNAL_NOTE' : 'MESSAGE' });
  if (firstResponseLate && !firstResponseBreachAlreadyRecorded) await TicketHistory.create({ actor: req.user.id, ticketId: ticket.ticketId, action: 'FIRST_RESPONSE_SLA_BREACHED', details: { deadline: ticket.firstResponseDueAt } });
  const io = req.app.get('io');
  if (!body.private) {
    io?.to(`ticket:${ticket.ticketId}`).emit('ticket:message', { ticketId: ticket.ticketId });
    if (req.user.role === 'CUSTOMER') {
      const recipients = ticket.assignee ? [ticket.assignee] : (await User.find({ role: 'AGENT', active: true }).select('_id')).map(u => u.id);
      await notifyUsers(io, recipients, { type: 'NEW_MESSAGE', text: `New reply on ticket ${ticket.ticketId}`, ticketId: ticket.ticketId });
    } else await notifyUser(io, ticket.customer, { type: 'NEW_MESSAGE', text: `Support replied on ticket ${ticket.ticketId}`, ticketId: ticket.ticketId });
  }
  res.status(201).json({ message: { ...ticket.messages.at(-1).toObject(), author: publicUser(req.user) } });
}));

app.post('/api/tickets/:id/feedback', auth, asyncRoute(async (req, res) => {
  if (req.user.role !== 'CUSTOMER') throw fail(403, 'Only customers can submit feedback');
  const input = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().trim().max(1000).optional().default('') }).parse(req.body);
  const ticket = await Ticket.findOne({ ticketId: req.params.id });
  if (!ticket) throw fail(404, 'Ticket not found');
  if (String(ticket.customer) !== req.user.id) throw fail(403, 'You cannot submit feedback for this ticket');
  if (!['RESOLVED','CLOSED'].includes(ticket.status)) throw fail(409, 'Feedback is available after resolution');
  if (ticket.feedback?.submittedAt) throw fail(409, 'Feedback has already been submitted');
  ticket.feedback = { ...input, submittedAt: new Date() };
  await ticket.save();
  await TicketHistory.create({ actor: req.user.id, ticketId: ticket.ticketId, action: 'FEEDBACK_SUBMITTED', details: { rating: input.rating } });
  res.status(201).json({ feedback: ticket.feedback });
}));

app.get('/api/agents', auth, roles('ADMIN'), asyncRoute(async (_req, res) => res.json({ agents: await User.find({ role: 'AGENT', active: true }).select('name email department') })));
app.get('/api/analytics/overview', auth, roles('ADMIN','AGENT'), asyncRoute(async (_req, res) => {
  const [statuses, priorities, categories, total, overdue, agents, customers, satisfaction] = await Promise.all([
    Ticket.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Ticket.aggregate([{ $group: { _id: '$priority', count: { $sum: 1 } } }]),
    Ticket.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]),
    Ticket.countDocuments(), Ticket.countDocuments({ status: { $nin: ['RESOLVED','CLOSED'] }, $or: [{ slaDeadline: { $lt: new Date() } }, { firstResponseAt: null, firstResponseDueAt: { $lt: new Date() } }] }),
    User.countDocuments({ role: 'AGENT', active: true }), User.countDocuments({ role: 'CUSTOMER', active: true }),
    Ticket.aggregate([{ $match: { 'feedback.rating': { $gte: 1 } } }, { $group: { _id: null, average: { $avg: '$feedback.rating' }, responses: { $sum: 1 } } }])
  ]);
  res.json({ total, overdue, agents, customers, satisfaction: satisfaction[0]?.average || 0, feedbackResponses: satisfaction[0]?.responses || 0, statuses: Object.fromEntries(statuses.map(x => [x._id, x.count])), priorities: Object.fromEntries(priorities.map(x => [x._id, x.count])), categories: Object.fromEntries(categories.map(x => [x._id || 'Uncategorized', x.count])) });
}));
app.get('/api/notifications', auth, asyncRoute(async (req, res) => res.json({ notifications: await Notification.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(50) })));
app.patch('/api/notifications/:id/read', auth, asyncRoute(async (req, res) => {
  const notification = await Notification.findOneAndUpdate({ _id: req.params.id, user: req.user.id, readAt: null }, { $set: { readAt: new Date() } }, { returnDocument: 'after' });
  if (!notification && !await Notification.exists({ _id: req.params.id, user: req.user.id })) throw fail(404, 'Notification not found');
  res.json({ ok: true });
}));
app.post('/api/notifications/read-all', auth, asyncRoute(async (req, res) => {
  const result = await Notification.updateMany({ user: req.user.id, readAt: null }, { $set: { readAt: new Date() } });
  res.json({ updated: result.modifiedCount });
}));
app.get('/api/history/:ticketId', auth, asyncRoute(async (req, res) => {
  const ticket = await Ticket.findOne({ ticketId: req.params.ticketId }); if (!ticket) throw fail(404, 'Ticket not found'); if (!canSee(ticket, req.user)) throw fail(403, 'Forbidden');
  res.json({ history: await TicketHistory.find(historyFilter(ticket.ticketId, req.user.role)).populate('actor', 'name role').sort({ createdAt: -1 }) });
}));

app.get('/api/dashboard/customer', auth, roles('CUSTOMER'), asyncRoute(async (req, res) => {
  const customer = req.user.id;
  const [total, open, waiting, resolved, recentTickets] = await Promise.all([
    Ticket.countDocuments({ customer }),
    Ticket.countDocuments({ customer, status: { $in: ['OPEN','ASSIGNED','IN_PROGRESS','ESCALATED','REOPENED'] } }),
    Ticket.countDocuments({ customer, status: 'WAITING_FOR_CUSTOMER' }),
    Ticket.countDocuments({ customer, status: { $in: ['RESOLVED','CLOSED'] } }),
    Ticket.find({ customer }).populate('customer', 'name email').populate('assignee', 'name email').sort({ updatedAt: -1 }).limit(6)
  ]);
  res.json({ total, open, waiting, resolved, recentTickets: recentTickets.map(ticket => serializeTicket(ticket, req.user)) });
}));

app.use((err, _req, res, _next) => {
  const uploadMessages = {
    LIMIT_FILE_SIZE: 'Each file must be 5 MB or smaller',
    LIMIT_FILE_COUNT: 'You can upload at most 5 files at a time',
    LIMIT_UNEXPECTED_FILE: 'Unexpected file field; use the files field'
  };
  const status = err.status || (err.name === 'ZodError' || err.name === 'MulterError' ? 400 : err.code === 11000 ? 409 : 500);
  const message = uploadMessages[err.code] || (status === 500 ? 'Something went wrong. Please try again.' : err.name === 'ZodError' ? err.issues.map(x => x.message).join(', ') : err.message);
  res.status(status).json({ error: message });
});
