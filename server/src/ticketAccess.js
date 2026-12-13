export function canAccessTicket(user, ticket) {
  if (!user || !ticket) return false;
  const customerId = ticket.customer?._id || ticket.customer;
  const assigneeId = ticket.assignee?._id || ticket.assignee;
  if (user.role === 'ADMIN') return true;
  if (user.role === 'CUSTOMER') return String(customerId) === String(user.id);
  if (user.role === 'AGENT') return !assigneeId || String(assigneeId) === String(user.id);
  return false;
}

export const canJoinTicket = canAccessTicket;

export function historyFilter(ticketId, role) {
  const filter = { ticketId };
  if (role === 'CUSTOMER') filter.action = { $ne: 'INTERNAL_NOTE' };
  return filter;
}
