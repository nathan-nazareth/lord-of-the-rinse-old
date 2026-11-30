import { createFileRoute, redirect } from '@tanstack/react-router';
import * as React from 'react';
import { AdminNav } from '@/components/admin/AdminNav';
import { useCatalog } from '@/hooks/useCatalog';
import { useResetDiscountTiers, useUpdateDiscountTiers } from '@/hooks/useAdminDiscountTiers';
import { useAdminStore } from '@/stores/useAdminStore';
import { parseDiscountTiers, type DiscountTierRow } from '@/utils/validators';

export const Route = createFileRoute('/admin/discounts')({
  beforeLoad: () => {
    document.title = 'Discounts · Admin · Lord of the Rinse';
    const store = useAdminStore.getState();
    if (store.isTokenExpired()) store.clearAuth();
    if (!store.isAuthenticated) {
      throw redirect({ to: '/admin' });
    }
  },
  component: AdminDiscountsPage,
});

function AdminDiscountsPage() {
  const isAuthenticated = useAdminStore((s) => s.isAuthenticated);
  const { data: catalog, isLoading } = useCatalog();
  const updateTiers = useUpdateDiscountTiers();
  const resetTiers = useResetDiscountTiers();
  // null means the form still mirrors the published tiers; a value means the
  // operator has unsaved edits.
  const [draft, setDraft] = React.useState<DiscountTierRow[] | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);

  if (!isAuthenticated) return null;
  if (isLoading) return <div className="p-8">Loading…</div>;

  const published = catalog?.settings?.discount_tiers ?? [];
  const rows =
    draft ??
    published.map((tier) => ({
      minItems: String(tier.minItems),
      percent: String(tier.percent),
    }));

  const setRow = (index: number, patch: Partial<DiscountTierRow>) => {
    setDraft(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const save = () => {
    setFormError(null);
    const result = parseDiscountTiers(rows);
    if ('error' in result) {
      setFormError(result.error);
      return;
    }
    updateTiers.mutate(result.tiers, { onSuccess: () => setDraft(null) });
  };

  const restoreDefaults = () => {
    setFormError(null);
    resetTiers.mutate(undefined, { onSuccess: () => setDraft(null) });
  };

  return (
    <div className="p-6">
      <AdminNav />
      <h1 className="text-2xl font-semibold mt-4 mb-2">Bulk discounts</h1>
      <p className="text-sm text-ink-600 mb-4 max-w-2xl">
        These tiers are the pricing policy the storefront quotes and checkout charges. The highest
        tier the cart reaches wins, so a 4-item tier beats a 2-item tier. Save with no tiers to turn
        bulk discounts off.
      </p>

      <table className="w-full text-left border-collapse max-w-xl">
        <thead>
          <tr className="border-b border-ink-200 text-sm text-ink-500">
            <th className="py-2 pr-4">From (items)</th>
            <th className="py-2 pr-4">Discount (%)</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are edited in place, index is the identity
            <tr key={index} className="border-b border-ink-100">
              <td className="py-2 pr-4">
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={row.minItems}
                  aria-label={`Tier ${index + 1} minimum items`}
                  onChange={(event) => setRow(index, { minItems: event.target.value })}
                  className="w-28 rounded-md border border-ink-300 px-2 py-1"
                />
              </td>
              <td className="py-2 pr-4">
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={row.percent}
                  aria-label={`Tier ${index + 1} discount percent`}
                  onChange={(event) => setRow(index, { percent: event.target.value })}
                  className="w-28 rounded-md border border-ink-300 px-2 py-1"
                />
              </td>
              <td className="py-2">
                <button
                  type="button"
                  onClick={() => setDraft(rows.filter((_, i) => i !== index))}
                  className="text-sm text-red-700 hover:underline"
                >
                  Remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex flex-wrap items-center gap-3 mt-4">
        <button
          type="button"
          onClick={() => setDraft([...rows, { minItems: '', percent: '' }])}
          className="rounded-md border border-ink-300 px-3 py-1.5 text-sm hover:bg-ink-50"
        >
          Add tier
        </button>
        <button
          type="button"
          onClick={save}
          disabled={updateTiers.isPending}
          className="rounded-md bg-amber-600 px-3 py-1.5 text-sm text-white disabled:opacity-50"
        >
          {updateTiers.isPending ? 'Saving…' : 'Save tiers'}
        </button>
        <button
          type="button"
          onClick={restoreDefaults}
          disabled={resetTiers.isPending}
          className="rounded-md border border-ink-300 px-3 py-1.5 text-sm hover:bg-ink-50 disabled:opacity-50"
        >
          Restore platform defaults
        </button>
      </div>

      {formError ? <p className="mt-3 text-sm text-red-700">{formError}</p> : null}
      {updateTiers.isSuccess ? (
        <p className="mt-3 text-sm text-green-700">Tiers saved. The storefront now quotes them.</p>
      ) : null}
      {resetTiers.isSuccess ? (
        <p className="mt-3 text-sm text-green-700">Platform defaults restored.</p>
      ) : null}
      {updateTiers.error ? (
        <p className="mt-3 text-sm text-red-700">{updateTiers.error.message}</p>
      ) : null}
      {resetTiers.error ? (
        <p className="mt-3 text-sm text-red-700">{resetTiers.error.message}</p>
      ) : null}
    </div>
  );
}
