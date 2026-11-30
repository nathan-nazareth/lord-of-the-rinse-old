import { useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchWithAuth } from '@/hooks/useAdminCatalog';
import { useAdminStore } from '@/stores/useAdminStore';
import type { DiscountTier } from '@/types/catalog';

// The bulk-discount policy the storefront quotes and checkout charges lives
// in Postgres (`commerce_settings.discount_tiers`). The admin writes it
// through the settings route; the storefront reads the resolved list back
// from the public catalog, so there is one source of truth. The legacy
// SQLite discount table is not the pricing source and is not written here.
const SETTINGS_URL = '/api/admin/settings';

export function useUpdateDiscountTiers() {
  const authToken = useAdminStore((s) => s.authToken);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (tiers: DiscountTier[]) =>
      fetchWithAuth<{ key: string; value: string }>(
        SETTINGS_URL,
        {
          method: 'PUT',
          body: JSON.stringify({ key: 'discount_tiers', value: JSON.stringify(tiers) }),
        },
        authToken,
      ),
    onSuccess: () => {
      // The catalog publishes the resolved tiers; refetch it so the admin
      // form (and any storefront tab) quotes the new policy.
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
    },
  });
}

export function useResetDiscountTiers() {
  const authToken = useAdminStore((s) => s.authToken);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      try {
        return await fetchWithAuth<{ success: boolean }>(
          `${SETTINGS_URL}/discount_tiers`,
          { method: 'DELETE' },
          authToken,
        );
      } catch (error) {
        // The setting only exists once an operator overrides the defaults,
        // so a 404 means the platform defaults are already in force.
        if (error instanceof Error && error.message === 'Setting not found') {
          return { success: true };
        }
        throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
    },
  });
}
