import 'dotenv/config';
import http from 'node:http';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { app } from './app.js';
import { User, Ticket } from './models.js';
import { canJoinTicket } from './ticketAccess.js';
import { startSlaMonitor } from './jobs/slaMonitor.js';

const httpServer = http.createServer(app);
const io = new Server(httpServer, { cors: { origin: process.env.CLIENT_URL || 'http://localhost:5173' } });
io.use(async (socket, next) => {
  try {
    const claims = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET);
    const user = await User.findById(claims.sub).select('role active');
    if (!user?.active || user.role !== claims.role) return next(new Error('Authentication required'));
    socket.user = { id: user.id, role: user.role };
    await socket.join(`user:${user.id}`);
    next();
  }
  catch { next(new Error('Authentication required')); }
});
io.on('connection', socket => socket.on('ticket:join', async (ticketId, acknowledge) => {
  const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
  if (typeof ticketId !== 'string' || !/^RX-\d+$/.test(ticketId)) return reply({ ok: false });
  try {
    const ticket = await Ticket.findOne({ ticketId }).select('customer assignee');
    if (!canJoinTicket(socket.user, ticket)) return reply({ ok: false });
    await socket.join(`ticket:${ticket.ticketId}`);
    reply({ ok: true });
  } catch { reply({ ok: false }); }
}));
app.set('io', io);

await mongoose.connect(process.env.MONGODB_URI);
startSlaMonitor(io);
const port = process.env.PORT || 4000;
httpServer.listen(port, () => console.log(`ResolveX API listening on ${port}`));
