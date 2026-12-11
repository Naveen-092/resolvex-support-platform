import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { User, Ticket, Notification, TicketHistory } from './models.js';
import { canTransition } from './workflow.js';

export const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 60 }));

const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const fail = (status, message) => Object.assign(new Error(message), { status });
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
const canSee = (ticket, user) => user.role !== 'CUSTOMER' || String(ticket.customer?._id || ticket.customer) === user.id;
const priSla = { CRITICAL: 2, HIGH: 8, MEDIUM: 24, LOW: 48 };

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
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

app.get('/api/tickets', auth, asyncRoute(async (req, res) => {
  const { status, priority, search = '', page = '1', limit = '10' } = req.query;
  const filter = req.user.role === 'CUSTOMER' ? { customer: req.user.id } : {};
  if (req.user.role === 'AGENT') filter.$or = [{ assignee: req.user.id }, { assignee: null }];
  if (status) filter.status = status; if (priority) filter.priority = priority;
  if (search) filter.$and = [{ $or: [{ ticketId: new RegExp(String(search).slice(0, 50), 'i') }, { title: new RegExp(String(search).slice(0, 50), 'i') }] }];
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
  const last = await Ticket.findOne({ ticketId: /^RX-/ }).sort({ ticketId: -1 }).select('ticketId');
  return `RX-${Math.max(10000, Number(last?.ticketId?.slice(3) || 9999) + 1)}`;
};
app.post('/api/tickets', auth, asyncRoute(async (req, res) => {
  const input = z.object({ title: z.string().min(5).max(120), description: z.string().min(10).max(5000), category: z.string().min(2).max(60), type: z.enum(['CUSTOMER', 'INTERNAL']).optional(), priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional() }).parse(req.body);
  if (req.user.role === 'CUSTOMER' && input.type === 'INTERNAL') throw fail(403, 'Customers cannot create internal requests');
  let ticket;
  for (let i = 0; i < 3; i++) {
    try { ticket = await Ticket.create({ ...input, ticketId: await newTicketId(), customer: req.user.id, slaDeadline: new Date(Date.now() + (priSla[input.priority || 'MEDIUM'] * 3600000)) }); break; }
    catch (e) { if (e.code !== 11000 || i === 2) throw e; }
  }
  await TicketHistory.create({ actor: req.user.id, ticketId: ticket.ticketId, action: 'CREATED' });
  res.status(201).json({ ticket: serializeTicket(ticket, req.user) });
}));
app.get('/api/tickets/:id', auth, asyncRoute(async (req, res) => {
  const ticket = await Ticket.findOne({ ticketId: req.params.id }).populate('customer', 'name email').populate('assignee', 'name email').populate('messages.author', 'name role');
  if (!ticket) throw fail(404, 'Ticket not found'); if (!canSee(ticket, req.user)) throw fail(403, 'You cannot view this ticket');
  if (req.user.role === 'AGENT' && ticket.assignee && String(ticket.assignee._id) !== req.user.id) throw fail(403, 'This ticket is assigned to another agent');
  res.json({ ticket: serializeTicket(ticket, req.user) });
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
  res.json({ ticket: serializeTicket(ticket, req.user) });
}));

app.post('/api/tickets/:id/messages', auth, asyncRoute(async (req, res) => {
  const body = z.object({ body: z.string().trim().min(1).max(5000), private: z.boolean().optional() }).parse(req.body);
  const ticket = await Ticket.findOne({ ticketId: req.params.id }); if (!ticket) throw fail(404, 'Ticket not found');
  if (!canSee(ticket, req.user)) throw fail(403, 'You cannot access this conversation');
  if (req.user.role === 'AGENT' && ticket.assignee && String(ticket.assignee) !== req.user.id) throw fail(403, 'This ticket is assigned to another agent');
  if (body.private && req.user.role === 'CUSTOMER') throw fail(403, 'Customers cannot add internal notes');
  ticket.messages.push({ author: req.user.id, body: body.body, private: !!body.private });
  if (!ticket.firstResponseAt && req.user.role !== 'CUSTOMER' && !body.private) ticket.firstResponseAt = new Date();
  if (ticket.status === 'OPEN' && req.user.role !== 'CUSTOMER') ticket.status = 'IN_PROGRESS';
  await ticket.save(); await TicketHistory.create({ actor: req.user.id, ticketId: ticket.ticketId, action: body.private ? 'INTERNAL_NOTE' : 'MESSAGE' });
  const io = req.app.get('io'); if (io && !body.private) io.to(`ticket:${ticket.ticketId}`).emit('ticket:message', { ticketId: ticket.ticketId });
  res.status(201).json({ message: { ...ticket.messages.at(-1).toObject(), author: publicUser(req.user) } });
}));

app.get('/api/agents', auth, roles('ADMIN'), asyncRoute(async (_req, res) => res.json({ agents: await User.find({ role: 'AGENT', active: true }).select('name email department') })));
app.get('/api/analytics/overview', auth, roles('ADMIN','AGENT'), asyncRoute(async (_req, res) => {
  const [statuses, priorities, total, overdue, agents, customers] = await Promise.all([
    Ticket.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Ticket.aggregate([{ $group: { _id: '$priority', count: { $sum: 1 } } }]),
    Ticket.countDocuments(), Ticket.countDocuments({ slaDeadline: { $lt: new Date() }, status: { $nin: ['RESOLVED','CLOSED'] } }),
    User.countDocuments({ role: 'AGENT', active: true }), User.countDocuments({ role: 'CUSTOMER', active: true })
  ]);
  res.json({ total, overdue, agents, customers, statuses: Object.fromEntries(statuses.map(x => [x._id, x.count])), priorities: Object.fromEntries(priorities.map(x => [x._id, x.count])) });
}));
app.get('/api/notifications', auth, asyncRoute(async (req, res) => res.json({ notifications: await Notification.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(20) })));
app.get('/api/history/:ticketId', auth, asyncRoute(async (req, res) => {
  const ticket = await Ticket.findOne({ ticketId: req.params.ticketId }); if (!ticket) throw fail(404, 'Ticket not found'); if (!canSee(ticket, req.user)) throw fail(403, 'Forbidden');
  res.json({ history: await TicketHistory.find({ ticketId: ticket.ticketId }).populate('actor', 'name role').sort({ createdAt: -1 }) });
}));

app.use((err, _req, res, _next) => {
  const status = err.status || (err.name === 'ZodError' ? 400 : err.code === 11000 ? 409 : 500);
  res.status(status).json({ error: status === 500 ? 'Something went wrong. Please try again.' : err.name === 'ZodError' ? err.issues.map(x => x.message).join(', ') : err.message });
});
