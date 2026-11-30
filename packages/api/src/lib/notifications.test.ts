import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Shared table markers so the @lotr/db mock can tell which table a chain
// is reading from, mirroring how the routes pass schema objects to
// drizzle's .from()/.update().
const T = vi.hoisted(() => ({
  attempts: { marker: 'notificationAttempts' },
  orders: { marker: 'orders' },
  lines: { marker: 'orderLines' },
  settings: { marker: 'commerceSettings' },
}));

const dbState = vi.hoisted(() => ({
  attempts: [] as Array<Record<string, unknown>>,
  orders: [] as Array<Record<string, unknown>>,
  lines: [] as Array<Record<string, unknown>>,
  updates: [] as Array<{ table: string; patch: Record<string, unknown> }>,
  txUpdates: [] as Array<{ table: string; patch: Record<string, unknown> }>,
}));

vi.mock('@lotr/db/schema', () => ({
  notificationAttempts: T.attempts,
  orders: T.orders,
  orderLines: T.lines,
  commerceSettings: T.settings,
}));

vi.mock('@lotr/db', () => {
  function rowsFor(table: { marker: string }): Array<Record<string, unknown>> {
    if (table === T.attempts) return dbState.attempts;
    if (table === T.orders) return dbState.orders;
    if (table === T.lines) return dbState.lines;
    return [];
  }
  function makeChain(table: { marker: string }) {
    const chain = {
      where: vi.fn(() => chain),
      for: vi.fn(() => chain),
      orderBy: vi.fn(() => chain),
      limit: vi.fn(() => Promise.resolve(rowsFor(table))),
      then: (
        resolve: (rows: Array<Record<string, unknown>>) => unknown,
        reject?: (e: unknown) => unknown,
      ) => Promise.resolve(rowsFor(table)).then(resolve, reject),
    };
    return chain;
  }
  const db = {
    select: vi.fn(() => ({
      from: (table: { marker: string }) => makeChain(table),
    })),
    update: vi.fn((table: { marker: string }) => ({
      set: (patch: Record<string, unknown>) => ({
        where: vi.fn(() => {
          dbState.updates.push({ table: table.marker, patch });
          return Promise.resolve([patch]);
        }),
      }),
    })),
    transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        select: vi.fn(() => ({ from: (t: { marker: string }) => makeChain(t) })),
        update: vi.fn((t: { marker: string }) => ({
          set: (patch: Record<string, unknown>) => ({
            where: vi.fn(() => {
              dbState.txUpdates.push({ table: t.marker, patch });
              return Promise.resolve([patch]);
            }),
          }),
        })),
      };
      return fn(tx);
    }),
  };
  return {
    db,
    sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values })),
  };
});

const { dispatchNotification } = await import('./notifications');

const ORDER = {
  id: 'order-1',
  reference: 'LOR-20260530-0001',
  customerName: 'Test Customer',
  customerEmail: 'customer@example.com',
  customerPhone: '+1 555 0100',
  total: '25.00',
};

const ATTEMPT = { id: 7, orderId: 'order-1', status: 'pending', attempts: 2 };

function seedPendingAttempt(): void {
  dbState.attempts = [{ ...ATTEMPT }];
  dbState.orders = [{ ...ORDER }];
  dbState.lines = [{ displayName: 'Lavender Dreams', quantity: 2, unitPrice: '12.50' }];
}

beforeEach(() => {
  dbState.attempts = [];
  dbState.orders = [];
  dbState.lines = [];
  dbState.updates = [];
  dbState.txUpdates = [];
  vi.stubGlobal('fetch', vi.fn());
  process.env.WEB3FORMS_ACCESS_KEY = 'test-access-key';
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.WEB3FORMS_ACCESS_KEY;
  vi.restoreAllMocks();
});

describe('dispatchNotification', () => {
  it('records a skipped attempt and never calls fetch without an access key', async () => {
    delete process.env.WEB3FORMS_ACCESS_KEY;
    await dispatchNotification('order-1');
    expect(fetch).not.toHaveBeenCalled();
    expect(dbState.updates).toEqual([
      expect.objectContaining({
        table: 'notificationAttempts',
        patch: expect.objectContaining({ status: 'skipped' }),
      }),
    ]);
  });

  it('claims a pending attempt, posts the payload and records sent', async () => {
    seedPendingAttempt();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, text: async () => '{"success":true}' })),
    );
    await dispatchNotification('order-1');
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init).toBeDefined();
    const body = JSON.parse(String(init?.body));
    expect(body.access_key).toBe('test-access-key');
    expect(dbState.txUpdates).toEqual([
      expect.objectContaining({
        table: 'notificationAttempts',
        patch: expect.objectContaining({ status: 'sending' }),
      }),
    ]);
    expect(dbState.updates).toEqual([
      expect.objectContaining({
        table: 'notificationAttempts',
        patch: expect.objectContaining({ status: 'sent', lastError: null }),
      }),
    ]);
    expect(dbState.updates[0].patch.attempts).toBeTruthy();
  });

  it('bails without fetching when another caller already claimed the attempt', async () => {
    seedPendingAttempt();
    dbState.attempts = [{ ...ATTEMPT, status: 'sending' }];
    await dispatchNotification('order-1');
    expect(fetch).not.toHaveBeenCalled();
    expect(dbState.updates).toEqual([]);
  });

  it('sanitizes upstream errors and records failed with the attempt count bumped', async () => {
    seedPendingAttempt();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 422,
        text: async () => 'access_key=test-access-key for customer@example.com',
      })),
    );
    await dispatchNotification('order-1');
    const patch = dbState.updates[0].patch;
    expect(patch.status).toBe('failed');
    expect(String(patch.lastError)).toContain('Web3Forms 422');
    expect(String(patch.lastError)).toContain('access_key=[redacted]');
    expect(String(patch.lastError)).toContain('[email]');
    expect(String(patch.lastError)).not.toContain('test-access-key');
    expect(String(patch.lastError)).not.toContain('customer@example.com');
  });

  it('records failed and resolves when the network call throws', async () => {
    seedPendingAttempt();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('socket hung up');
      }),
    );
    await dispatchNotification('order-1');
    expect(dbState.updates[0].patch).toMatchObject({
      status: 'failed',
      lastError: 'socket hung up',
    });
  });

  it('rethrows with both causes when the failure record itself fails', async () => {
    seedPendingAttempt();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('socket hung up');
      }),
    );
    const { db } = await import('@lotr/db');
    vi.mocked(db.update).mockImplementationOnce(() => {
      throw new Error('db write failed');
    });
    await expect(dispatchNotification('order-1')).rejects.toThrow(
      /socket hung up.*db write failed|db write failed.*socket hung up/,
    );
  });
});
