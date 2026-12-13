import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User, Ticket, Category, SLAPolicy } from './models.js';
import { demoTicketTimestamps } from './seedUtils.js';

try {
  await mongoose.connect(process.env.MONGODB_URI);
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword || adminPassword.length < 12) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) in server/.env before seeding.');
  }

  const users = [];
  users.push(await User.findOneAndUpdate(
    { email: adminEmail.toLowerCase() },
    { name: 'ResolveX Admin', email: adminEmail, role: 'ADMIN', active: true, password: await bcrypt.hash(adminPassword, 12) },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  ));

  const demoPassword = await bcrypt.hash('DemoPass123!', 12);
  const demoUsers = [
    ['Jordan Lee','jordan@resolvex.local','AGENT','Product'],
    ['Taylor Kim','taylor@resolvex.local','AGENT','Billing'],
    ['Morgan Chen','morgan@resolvex.local','AGENT','IT'],
    ['Avery Patel','avery@example.com','CUSTOMER','General'],
    ['Riley Singh','riley@example.com','CUSTOMER','General'],
    ['Casey Brown','casey@example.com','CUSTOMER','General'],
    ['Jamie Shah','jamie@example.com','CUSTOMER','General'],
    ['Drew Wilson','drew@example.com','CUSTOMER','General']
  ];
  for (const [name, email, role, department] of demoUsers) {
    users.push(await User.findOneAndUpdate(
      { email },
      { $set: { name, email, role, department, active: true, password: demoPassword } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    ));
  }

  const agents = users.filter(user => user.role === 'AGENT');
  const customers = users.filter(user => user.role === 'CUSTOMER');
  for (const [name, department] of [['Product support','Product'],['Billing & payments','Billing'],['Account access','Accounts'],['Technical issue','IT'],['Network','IT'],['Other','General']]) {
    await Category.updateOne({ name }, { $setOnInsert: { name, department, active: true } }, { upsert: true });
  }
  for (const [priority, firstResponseMinutes, resolutionHours] of [['CRITICAL',15,2],['HIGH',60,8],['MEDIUM',240,24],['LOW',480,48]]) {
    await SLAPolicy.updateOne({ priority }, { $setOnInsert: { priority, firstResponseMinutes, resolutionHours } }, { upsert: true });
  }
  const subjects = [
    ['Unable to access my account','I am getting an error when I try to sign in from my laptop.'],
    ['Question about my latest invoice','The amount looks different than I expected. Could someone help me understand it?'],
    ['Dashboard not loading','The reports page has been blank since this morning.'],
    ['Please update my account email','I need to change the email on my workspace profile.'],
    ['Network connection keeps dropping','My connection to the app drops every few minutes.'],
    ['Need help setting up notifications','I would like to receive updates about my open requests.']
  ];
  const priorities = ['MEDIUM','HIGH','LOW','CRITICAL','MEDIUM','HIGH'];
  const statuses = ['OPEN','IN_PROGRESS','WAITING_FOR_CUSTOMER','RESOLVED','ASSIGNED','ESCALATED','CLOSED','OPEN','IN_PROGRESS','RESOLVED','ASSIGNED','WAITING_FOR_CUSTOMER','OPEN','RESOLVED','ESCALATED'];
  const categories = ['Account access','Billing & payments','Product support','Technical issue','Network'];

  for (let i = 0; i < 15; i++) {
    const ticketId = `RX-${10001 + i}`;
    const [title, description] = subjects[i % subjects.length];
    const { createdAt, updatedAt } = demoTicketTimestamps(i);
    await Ticket.findOneAndUpdate(
      { ticketId },
      { $setOnInsert: {
        ticketId, title, description, category: categories[i % categories.length],
        priority: priorities[i % priorities.length], status: statuses[i],
        customer: customers[i % customers.length]._id,
        assignee: i % 3 === 0 ? null : agents[i % agents.length]._id,
        createdAt, updatedAt,
        slaDeadline: new Date(Date.now() + (i % 4 - 1) * 60 * 60 * 1000), messages: []
      } },
      { upsert: true, returnDocument: 'after', timestamps: false }
    );
  }

  console.log(`Seeded admin (${adminEmail}), ${agents.length} agents, ${customers.length} customers and 15 demo tickets.`);
  console.log('Agent/customer demo password: DemoPass123!');
} finally {
  await mongoose.disconnect().catch(() => {});
}
