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
const attachmentSchema = new mongoose.Schema({
  fileName: { type: String, required: true }, originalName: { type: String, required: true },
  mimeType: { type: String, required: true }, size: { type: Number, required: true },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, uploadedAt: { type: Date, default: Date.now }
}, { _id: true });

const ticketSchema = new mongoose.Schema({
  ticketId: { type: String, unique: true, index: true }, title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, required: true, maxlength: 5000 }, type: { type: String, enum: ['CUSTOMER', 'INTERNAL'], default: 'CUSTOMER' },
  category: { type: String, required: true }, priority: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'], default: 'MEDIUM' },
  status: { type: String, enum: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_CUSTOMER', 'ESCALATED', 'RESOLVED', 'CLOSED', 'REOPENED'], default: 'OPEN' },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  messages: [messageSchema], attachments: [attachmentSchema], firstResponseAt: Date, firstResponseDueAt: Date, firstResponseWarnedAt: Date, firstResponseBreachedAt: Date, resolvedAt: Date, slaDeadline: Date,
  slaWarnedAt: Date, slaBreachedAt: Date,
  feedback: { rating: { type: Number, min: 1, max: 5 }, comment: String, submittedAt: Date }
}, { timestamps: true });
ticketSchema.index({ status: 1, priority: 1, updatedAt: -1 });

const notificationSchema = new mongoose.Schema({ user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true }, type: { type: String, default: 'GENERAL' }, text: String, ticketId: String, readAt: Date }, { timestamps: true });
const historySchema = new mongoose.Schema({ actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, ticketId: String, action: String, details: mongoose.Schema.Types.Mixed }, { timestamps: true });
const categorySchema = new mongoose.Schema({ name: { type: String, required: true, unique: true, trim: true }, department: { type: String, default: 'General' }, active: { type: Boolean, default: true } }, { timestamps: true });
const slaPolicySchema = new mongoose.Schema({ priority: { type: String, enum: ['LOW','MEDIUM','HIGH','CRITICAL'], unique: true }, firstResponseMinutes: { type: Number, required: true, min: 1 }, resolutionHours: { type: Number, required: true, min: 1 } }, { timestamps: true });
const ticketCounterSchema = new mongoose.Schema({ name: { type: String, required: true, unique: true }, sequence: { type: Number, required: true, min: 10000 } }, { timestamps: true });

export const User = mongoose.model('User', userSchema);
export const Ticket = mongoose.model('Ticket', ticketSchema);
export const Notification = mongoose.model('Notification', notificationSchema);
export const TicketHistory = mongoose.model('TicketHistory', historySchema);
export const Category = mongoose.model('Category', categorySchema);
export const SLAPolicy = mongoose.model('SLAPolicy', slaPolicySchema);
export const TicketCounter = mongoose.model('TicketCounter', ticketCounterSchema);
