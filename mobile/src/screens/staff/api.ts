import { useQuery } from '@tanstack/react-query';

import { api, ApiError } from '@/lib/api/client';
import { staffQueueSchema } from '@/lib/api/schemas';

export function useStaffQueue() {
  return useQuery({ queryKey: ['staff-queue'], queryFn: () => api('/api/v1/staff/queue', staffQueueSchema) });
}

/** For routes that look an account up by username. */
export function accountError(e: unknown): string {
  if (e instanceof ApiError && e.status === 404) return 'No active account has that username.';
  return e instanceof Error ? e.message : 'Something went wrong. Try again.';
}
