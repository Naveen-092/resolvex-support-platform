export const allowedTransitions = {
  OPEN: ['ASSIGNED','IN_PROGRESS','ESCALATED'],
  ASSIGNED: ['IN_PROGRESS','WAITING_FOR_CUSTOMER','ESCALATED','RESOLVED'],
  IN_PROGRESS: ['WAITING_FOR_CUSTOMER','ESCALATED','RESOLVED'],
  WAITING_FOR_CUSTOMER: ['IN_PROGRESS','ESCALATED','RESOLVED'],
  ESCALATED: ['IN_PROGRESS','WAITING_FOR_CUSTOMER','RESOLVED'],
  RESOLVED: ['CLOSED','REOPENED'],
  CLOSED: ['REOPENED'],
  REOPENED: ['ASSIGNED','IN_PROGRESS','ESCALATED']
};

export function canTransition(current, next) {
  return current === next || Boolean(allowedTransitions[current]?.includes(next));
}
