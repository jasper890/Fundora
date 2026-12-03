import type { SupportCase } from '@/lib/api/schemas';
import type { Tone } from '@/lib/format/status';

export const CASE_KIND: Record<SupportCase['kind'], string> = {
  DISPUTE: 'Dispute',
  REFUND_ESCALATION: 'Refund question',
  SUPPORT: 'Support',
};

export const CASE_STATUS: Record<SupportCase['status'], { label: string; tone: Tone }> = {
  OPEN: { label: 'Open', tone: 'warning' },
  IN_REVIEW: { label: 'In review', tone: 'progress' },
  RESOLVED: { label: 'Resolved', tone: 'neutral' },
};

/** Request body for recording a case outcome; null while the server would refuse it. */
export function outcomeBody(resolve: boolean, outcome: string, note: string) {
  const o = outcome.trim();
  const n = note.trim();
  if (o.length > 500 || n.length > 2000 || (resolve && !o)) return null;
  return { status: resolve ? 'RESOLVED' : 'IN_REVIEW', ...(o ? { outcome: o } : {}), ...(n ? { note: n } : {}) };
}
