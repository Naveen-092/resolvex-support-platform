import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, select: false },
  role: { type: String, enum: ['CUSTOMER', 'AGENT', 'ADMIN'], default: 'CUSTOMER' },
  department: { type: String, default: 'General' }, active: { type: Boolean, default: true }
}, { timestamps: true });

const messageSchema = new mongoose.Schema({
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  body: { type: String, required: true, maxlength: 5000 }, private: { type: Boolean, default: false }
}, { timestamps: true });

const ticketSchema = new mongoose.Schema({
  ticketId: { type: String, unique: true, index: true }, title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, required: true, maxlength: 5000 }, type: { type: String, enum: ['CUSTOMER', 'INTERNAL'], default: 'CUSTOMER' },
  category: { type: String, required: true }, priority: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], default: 'MEDIUM' },
  status: { type: String, enum: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'ESCALATED', 'RESOLVED', 'CLOSED', 'REOPENED'], default: 'OPEN' },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  messages: [messageSchema], firstResponseAt: Date, resolvedAt: Date, slaDeadline: Date,
  feedback: { rating: { type: Number, min: 1, max: 5 }, comment: String, submittedAt: Date }
}, { timestamps: true });
ticketSchema.index({ status: 1, priority: 1, updatedAt: -1 });

const notificationSchema = new mongoose.Schema({ user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true }, text: String, ticketId: String, readAt: Date }, { timestamps: true });
const historySchema = new mongoose.Schema({ actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, ticketId: String, action: String, details: mongoose.Schema.Types.Mixed }, { timestamps: true });

export const User = mongoose.model('User', userSchema);
export const Ticket = mongoose.model('Ticket', ticketSchema);
export const Notification = mongoose.model('Notification', notificationSchema);
export const TicketHistory = mongoose.model('TicketHistory', historySchema);
