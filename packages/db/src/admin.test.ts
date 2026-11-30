import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { adminDb } from './admin';

describe('admin sqlite client lifecycle', () => {
  it('stays usable after the event loop drains', async () => {
    // 'beforeExit' fires whenever the event loop empties — not when the
    // process exits. A shutdown hook registered on it closed the shared
    // libsql client while the API was still serving, and every later
    // admin query failed with CLIENT_CLOSED. Running the listeners here
    // reproduces the drain, so the client has to survive them.
    for (const listener of process.listeners('beforeExit')) {
      (listener as () => void)();
    }

    const rows = await adminDb.all(sql`select 1 as ok`);
    expect(rows).toEqual([{ ok: 1 }]);
  });
});
