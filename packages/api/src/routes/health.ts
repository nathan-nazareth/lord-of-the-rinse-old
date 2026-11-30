import { db } from '@lotr/db';
import { sql } from 'drizzle-orm';
import { Hono } from 'hono';

const health = new Hono();

health.get('/', (c) => c.json({ status: 'ok' }));

// Deploy platforms and uptime monitors want proof the API can actually
// reach its database, not just that the process answers. The default
// probe stays cheap; pass ?deep=1 to include the database check.
health.get('/deep', async (c) => {
  const startedAt = Date.now();
  try {
    await db.execute(sql`select 1`);
    return c.json({ status: 'ok', database: 'ok', latencyMs: Date.now() - startedAt });
  } catch (err) {
    console.error('[health] database check failed:', err);
    return c.json({ status: 'degraded', database: 'unreachable' }, 503);
  }
});

export default health;
