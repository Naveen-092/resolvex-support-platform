export function demoTicketTimestamps(index, now = Date.now()) {
  const createdAt = new Date(now - index * 60 * 60 * 1000);
  const updatedAt = new Date(now - Math.max(0, index * 60 * 60 * 1000 - 30 * 60 * 1000));
  return { createdAt, updatedAt };
}
