import 'dotenv/config';
import http from 'node:http';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { app } from './app.js';

const httpServer = http.createServer(app);
const io = new Server(httpServer, { cors: { origin: process.env.CLIENT_URL || 'http://localhost:5173' } });
io.use((socket, next) => {
  try { socket.user = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET); next(); }
  catch { next(new Error('Authentication required')); }
});
io.on('connection', socket => socket.on('ticket:join', ticketId => socket.join(`ticket:${ticketId}`)));
app.set('io', io);

await mongoose.connect(process.env.MONGODB_URI);
const port = process.env.PORT || 4000;
httpServer.listen(port, () => console.log(`ResolveX API listening on ${port}`));
