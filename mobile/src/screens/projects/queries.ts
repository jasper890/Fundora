import { useQueries, useQuery } from '@tanstack/react-query';

import { api } from '@/lib/api/client';
import { activitySchema, invitesSchema, programsSchema } from '@/lib/api/schemas';
import { testnetBalance } from '@/lib/wallet/testnet';

export function usePrograms() {
  return useQuery({ queryKey: ['programs'], queryFn: () => api('/api/v1/programs', programsSchema) });
}

export function useActivity() {
  return useQuery({ queryKey: ['activity'], queryFn: () => api('/api/v1/activity', activitySchema) });
}

export function useInvites(programId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['invites', programId],
    queryFn: () => api(`/api/v1/programs/${programId}/invites`, invitesSchema),
    enabled,
  });
}

/** Horizon balances, cached under the same key the wallet screen uses. */
export function useBalances(addresses: string[]) {
  return useQueries({
    queries: addresses.map((address) => ({
      queryKey: ['wallet-balance', address],
      queryFn: () => testnetBalance(address),
    })),
  });
}
