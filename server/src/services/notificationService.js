import { Notification } from '../models.js';

export async function notifyUser(io, userId, { type = 'GENERAL', text, ticketId }) {
  if (!userId || !text) return null;
  const notification = await Notification.create({ user: userId, type, text, ticketId });
  io?.to(`user:${userId}`).emit('notification:new', notification);
  return notification;
}

export async function notifyUsers(io, userIds, payload) {
  const ids = [...new Set((userIds || []).filter(Boolean).map(id => String(id)))];
  return Promise.all(ids.map(id => notifyUser(io, id, payload)));
}
