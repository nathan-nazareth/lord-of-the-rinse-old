import { db } from '@lotr/db';
import { commerceSettings } from '@lotr/db/schema';
import { discountTiersSchema, settingsUpdateSchema } from '@lotr/shared/schemas';
import { eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { MAX_TIERS_VALUE_BYTES } from '../lib/discount-tiers';
import { adminAuth } from '../middleware/admin-auth';

const MAX_VALUE_LENGTH = 8192;
const MAX_KEY_LENGTH = 100;
const MAX_BATCH_SIZE = 100;

// The discount tiers setting is structured data with its own schema: the
// catalog and checkout resolve it through resolveDiscountTiers, which falls
// back to the platform defaults when the stored value is invalid. Validating
// at this write boundary turns what would be a silent "saved but ignored"
// fallback into a 422 the admin can act on.
function validateTiersValue(key: string, value: string): string | null {
  if (key !== 'discount_tiers') return null;
  if (value.length > MAX_TIERS_VALUE_BYTES) {
    return `discount_tiers must be ≤ ${MAX_TIERS_VALUE_BYTES} bytes`;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return 'discount_tiers must be a JSON array of tiers';
  }
  const result = discountTiersSchema.safeParse(parsed);
  if (!result.success) {
    return 'discount_tiers must be an array of { minItems: positive integer, percent: 0-100 }';
  }
  return null;
}

const settings = new Hono();

// Defense in depth: also enforce admin auth at the router level so a future
// refactor that moves this mount out from under the global `/api/admin/*`
// guard doesn't accidentally expose settings to the public.
settings.use('/*', adminAuth);

// GET /api/admin/settings — list all settings
settings.get('/', async (c) => {
  const rows = await db.select().from(commerceSettings);
  return c.json(rows);
});

// GET /api/admin/settings/:key — get single setting
settings.get('/:key', async (c) => {
  const key = c.req.param('key');
  const row = await db
    .select()
    .from(commerceSettings)
    .where(eq(commerceSettings.key, key))
    .limit(1);

  if (row.length === 0) {
    return c.json({ error: 'Setting not found' }, 404);
  }

  return c.json(row[0]);
});

// PUT /api/admin/settings — upsert a setting
settings.put('/', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }
  const parsed = settingsUpdateSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Validation failed', details: parsed.error.issues }, 400);
  }

  const { key, value } = parsed.data;
  if (key.length > MAX_KEY_LENGTH || value.length > MAX_VALUE_LENGTH) {
    return c.json(
      {
        error: `Key must be ≤ ${MAX_KEY_LENGTH} chars and value ≤ ${MAX_VALUE_LENGTH} chars`,
      },
      422,
    );
  }

  const tiersError = validateTiersValue(key, value);
  if (tiersError) {
    return c.json({ error: tiersError }, 422);
  }

  const [upserted] = await db
    .insert(commerceSettings)
    .values({ key, value })
    .onConflictDoUpdate({
      target: commerceSettings.key,
      set: { value, updatedAt: new Date() },
    })
    .returning();

  return c.json(upserted);
});

// PUT /api/admin/settings/batch — upsert multiple settings
settings.put('/batch', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  if (!Array.isArray(body)) {
    return c.json({ error: 'Expected an array of settings' }, 400);
  }
  if (body.length > MAX_BATCH_SIZE) {
    return c.json({ error: `Batch size must be ≤ ${MAX_BATCH_SIZE}` }, 422);
  }

  // Validate each item and collect errors so the admin sees *which* entries
  // were dropped — silently dropping invalid items hides data corruption.
  const validated: { key: string; value: string }[] = [];
  const rejected: { index: number; issues: unknown }[] = [];
  body.forEach((item: unknown, index: number) => {
    const r = settingsUpdateSchema.safeParse(item);
    if (r.success) {
      if (r.data.key.length > MAX_KEY_LENGTH || r.data.value.length > MAX_VALUE_LENGTH) {
        rejected.push({ index, issues: 'oversize' });
      } else {
        const tiersError = validateTiersValue(r.data.key, r.data.value);
        if (tiersError) {
          rejected.push({ index, issues: tiersError });
        } else {
          validated.push(r.data);
        }
      }
    } else {
      rejected.push({ index, issues: r.error.issues });
    }
  });

  if (validated.length === 0) {
    return c.json({ error: 'No valid settings provided', rejected }, 400);
  }

  // Run the whole batch as a single transaction so a mid-batch failure
  // can't leave a half-applied settings change.
  const results = await db.transaction(async (tx) => {
    const now = new Date();
    const rows = await tx
      .insert(commerceSettings)
      .values(validated.map(({ key, value }) => ({ key, value })))
      .onConflictDoUpdate({
        target: commerceSettings.key,
        set: { value: sql`excluded.value`, updatedAt: now },
      })
      .returning();
    return rows;
  });

  return c.json({ upserted: results, rejected });
});

// DELETE /api/admin/settings/:key — delete a setting
settings.delete('/:key', async (c) => {
  const key = c.req.param('key');

  const result = await db.delete(commerceSettings).where(eq(commerceSettings.key, key)).returning();

  if (result.length === 0) {
    return c.json({ error: 'Setting not found' }, 404);
  }

  return c.json({ success: true });
});

export default settings;
