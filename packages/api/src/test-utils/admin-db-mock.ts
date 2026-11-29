// Minimal stand-in for the admin SQLite database (@lotr/db/admin). The admin
// routes are the only consumers and they use a handful of drizzle chains, so
// the mock implements exactly those instead of pulling in a real libsql file.
export interface AdminRow {
  [key: string]: unknown;
}

interface AdminState {
  options?: AdminRow;
  discounts: AdminRow[];
  products: AdminRow[];
  nextId: number;
}

const state: AdminState = { discounts: [], products: [], nextId: 1 };

export function resetAdminDb(): void {
  state.options = undefined;
  state.discounts = [];
  state.products = [];
  state.nextId = 1;
}

export function adminDbState(): AdminState {
  return state;
}

// The column values are the row field names, so the mocked `eq` can compare
// them directly.
const tables = {
  adminOptions: {
    id: 'id',
    minPrice: 'minPrice',
    maxPrice: 'maxPrice',
    minSize: 'minSize',
    maxSize: 'maxSize',
    updatedAt: 'updatedAt',
  },
  adminDiscounts: {
    id: 'id',
    percentage: 'percentage',
    description: 'description',
    active: 'active',
    createdAt: 'createdAt',
    updatedAt: 'updatedAt',
  },
  adminProducts: {
    id: 'id',
    name: 'name',
    color: 'color',
    scent: 'scent',
    shape: 'shape',
    weight: 'weight',
    price: 'price',
    createdAt: 'createdAt',
    updatedAt: 'updatedAt',
  },
};

function rowsFor(table: unknown): AdminRow[] {
  if (table === tables.adminOptions) return state.options ? [state.options] : [];
  if (table === tables.adminDiscounts) return state.discounts;
  if (table === tables.adminProducts) return state.products;
  return [];
}

function matches(cond: unknown, row: AdminRow): boolean {
  const eq = (cond as { __eq?: { col: string; value: unknown } } | undefined)?.__eq;
  if (!eq) return true;
  return row[eq.col] === eq.value;
}

function makeSelect(table: unknown, filter?: (row: AdminRow) => boolean) {
  const rows = () => rowsFor(table).filter((row) => (filter ? filter(row) : true));
  return {
    where: (cond: unknown) => makeSelect(table, (row) => matches(cond, row)),
    limit: async (n?: number) => {
      const all = rows();
      return n === undefined ? all : all.slice(0, n);
    },
    then: (resolve: (v: AdminRow[]) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(rows()).then(resolve, reject),
  };
}

export function createAdminDbModule() {
  const adminDb = {
    select: () => ({ from: (table: unknown) => makeSelect(table) }),
    insert: (table: unknown) => ({
      values: (values: AdminRow) => {
        const commit = () => {
          if (table === tables.adminOptions) {
            state.options = { ...values };
            return [state.options];
          }
          if (table === tables.adminDiscounts) {
            const created = { id: state.nextId++, ...values };
            state.discounts.push(created);
            return [created];
          }
          if (table === tables.adminProducts) {
            const created = { id: state.nextId++, ...values };
            state.products.push(created);
            return [created];
          }
          return [];
        };
        return {
          onConflictDoUpdate: () => ({ returning: async () => commit() }),
          returning: async () => commit(),
        };
      },
    }),
    update: (table: unknown) => ({
      set: (patch: AdminRow) => ({
        where: (cond: unknown) => ({
          returning: async () => {
            const rows = rowsFor(table).filter((row) => matches(cond, row));
            for (const row of rows) Object.assign(row, patch);
            return rows;
          },
        }),
      }),
    }),
    delete: (table: unknown) => ({
      where: (cond: unknown) => {
        const doomed = rowsFor(table).filter((row) => matches(cond, row));
        state.discounts = state.discounts.filter((row) => !doomed.includes(row));
        state.products = state.products.filter((row) => !doomed.includes(row));
        return {
          then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
            Promise.resolve().then(resolve, reject),
        };
      },
    }),
  };

  return { adminDb, ...tables };
}

/** Stand-in for the `eq` operator of drizzle-orm. */
export function createDrizzleEqMock() {
  return {
    eq: (col: string, value: unknown) => ({ __eq: { col, value } }),
  };
}
