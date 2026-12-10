// One paid generation attempt per UTC day. A readiness error does not consume it.
export async function runSlot(storage, scheduledTime, prepare) {
  if (!Number.isFinite(scheduledTime)) throw new Error('Invalid schedule time');
  const day = new Date(scheduledTime).toISOString().slice(0, 10);
  const last = await storage.get('last-run');
  if (last?.day >= day) return 'already-attempted';
  const generate = await prepare();
  await storage.put('last-run', { day, state: 'started' });
  try {
    await generate();
    await storage.put('last-run', { day, state: 'complete' });
    return 'complete';
  } catch (error) {
    await storage.put('last-run', { day, state: 'failed' });
    throw error;
  }
}
