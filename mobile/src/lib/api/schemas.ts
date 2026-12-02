import { z } from 'zod';

const member = z.object({ user_id: z.string(), role: z.string(), active: z.boolean(), public_wallet: z.string() });

export const awardSchema = z.object({
  id: z.string(),
  program_id: z.string(),
  recipient_username: z.string(),
  status: z.string(),
  // Postgres bigint: arrives as a decimal string.
  last_confirmed_ledger: z.union([z.number(), z.string()]).nullable(),
  sponsor_hold: z.boolean(),
  verifier_hold: z.boolean(),
  evidence_revision: z.number(),
  evidence_digest: z.string(),
  verifier_sync_required: z.boolean(),
  sponsor_member: member,
  verifier_member: member,
  recipient_member: member,
  latest_evidence: z.object({ revision: z.number(), digest: z.string() }).nullable(),
  unresolved_operation: z.boolean(),
  // Optional so the app still reads a server that predates them.
  deadlines: z.object({ claim: z.string(), review: z.string(), payout: z.string() }).optional(),
  my_open_operation: z.boolean().optional(),
  changes_requested: z.boolean().optional(),
  my_roles: z.array(z.enum(['SPONSOR', 'VERIFIER', 'RECIPIENT'])),
});
export type Award = z.infer<typeof awardSchema>;

const baseUnits = z.string().regex(/^\d+$/);

export const awardsSchema = z.object({ amount_base_units: baseUnits, awards: z.array(awardSchema) });

export const evidenceSchema = z.object({
  id: z.string(),
  revision: z.number(),
  digest: z.string(),
  explanation: z.string(),
  source_ref: z.string(),
  created_at: z.string(),
  files: z.array(z.object({ id: z.string(), filename: z.string(), content_type: z.string(), size: z.number() })),
});
export type Evidence = z.infer<typeof evidenceSchema>;

export const noteSchema = z.object({
  id: z.string(),
  kind: z.enum(['REQUEST_CHANGES', 'DISPUTE']),
  note: z.string(),
  source_check: z.string(),
  evidence_revision: z.number(),
  author_username: z.string(),
  created_at: z.string(),
});
export type ReviewNote = z.infer<typeof noteSchema>;

const party = z.object({ username: z.string(), public_wallet: z.string().nullable() });

export const awardDetailSchema = z.object({
  award: awardSchema.extend({
    version: z.string(),
    // Optional so the app still reads a server that predates them.
    contract_id: z.string().nullable().optional(),
    parties: z.object({ sponsor: party, recipient: party, verifier: party }).optional(),
    replacement_candidates: z
      .array(z.object({ member_id: z.string(), username: z.string(), public_wallet: z.string() }))
      .default([]),
  }),
  program: z.object({
    id: z.string(),
    title: z.string(),
    requirements_text: z.string(),
    claim_deadline: z.string(),
    review_deadline: z.string(),
    payout_deadline: z.string(),
  }),
  amount_base_units: baseUnits,
  evidence: z.array(evidenceSchema),
  // Optional so the app still reads a server that predates notes.
  notes: z.array(noteSchema).default([]),
});
export type AwardDetail = z.infer<typeof awardDetailSchema>;

export const sessionSchema = z.union([
  z.object({
    authenticated: z.literal(true),
    username: z.string(),
    is_staff: z.boolean().default(false),
    can_create_program: z.boolean().default(false),
    memberships: z.array(
      // public_wallet is optional so the app still works against a server that predates it.
      z.object({ program_id: z.string(), role: z.string(), title: z.string(), public_wallet: z.string().optional() }),
    ),
  }),
  z.object({ authenticated: z.literal(false) }),
]);
export type SessionInfo = Extract<z.infer<typeof sessionSchema>, { authenticated: true }>;

export const loginSchema = z.object({
  authenticated: z.literal(true),
  username: z.string(),
  password_change_required: z.boolean(),
  access_token: z.string().optional(),
  refresh_token: z.string().optional(),
  expires_at: z.number().optional(),
});

export const beginSchema = z.object({
  reservation_id: z.string(),
  uploads: z.array(z.object({ path: z.string(), signedUrl: z.string() })),
});

export const anyOk = z.unknown();

const opStatus = z.enum(['BUILDING', 'PREPARED', 'SIGNED', 'SUBMITTED', 'UNKNOWN', 'CONFIRMED_SUCCESS', 'CONFIRMED_FAILED', 'ABANDONED']);
export type OpStatus = z.infer<typeof opStatus>;

export const chainPreviewSchema = z.object({
  action: z.string(),
  network_passphrase: z.string(),
  signer: z.string(),
  amount_base_units: baseUnits,
  maximum_fee_base_units: baseUnits,
  mode: z.enum(['fakerpc', 'live']),
  recipient: z.string().optional(),
  evidence_revision: z.number().nullable().optional(),
  // What the Rust signer checks the transaction against (docs/mobile/REDESIGN_PLAN.md, Interface 1).
  // zod drops unknown keys, so a field missing here makes signing refuse.
  contract_id: z.string().nullable().optional(),
  expected_version: z.string().nullable().optional(),
  evidence_digest: z.string().nullable().optional(),
  held: z.boolean().nullable().optional(),
  new_verifier_wallet: z.string().nullable().optional(),
  token_id: z.string().nullable().optional(),
  deploy: z
    .object({
      wasm_hash: z.string().nullable(),
      recipient: z.string(),
      verifier: z.string(),
      claim_deadline: z.string(),
      review_deadline: z.string(),
      payout_deadline: z.string(),
    })
    .nullable()
    .optional(),
});
export type ChainPreview = z.infer<typeof chainPreviewSchema>;

export const operationSchema = z.object({
  id: z.string(),
  status: opStatus,
  action: z.string().optional(),
  unsigned_xdr: z.string().nullable().optional(),
  preview: chainPreviewSchema.nullable().optional(),
  error_code: z.string().nullable().optional(),
  // The status route also says what and where, for the check and receipt screens.
  award_id: z.string().optional(),
  tx_hash: z.string().nullable().optional(),
  ledger: z.string().nullable().optional(),
  confirmed_ledger: z.union([z.number(), z.string()]).nullable().optional(),
  created_at: z.string().optional(),
});
export type Operation = z.infer<typeof operationSchema>;

export const openOperationSchema = z.object({ operation: operationSchema.nullable() });


// --- ADR-0004 routes (docs/mobile/REDESIGN_PLAN.md, Interface 3) ---

const role = z.enum(['SPONSOR', 'VERIFIER', 'RECIPIENT']);

export const programsSchema = z.object({
  programs: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      requirements_text: z.string(),
      my_role: role,
      claim_deadline: z.string(),
      review_deadline: z.string(),
      payout_deadline: z.string(),
      award_count: z.number(),
      award_limit: z.number(),
      members: z.array(
        z.object({
          id: z.string(),
          user_id: z.string(),
          username: z.string(),
          role,
          public_wallet: z.string().nullable(),
          active: z.boolean(),
        }),
      ),
    }),
  ),
});
export type Program = z.infer<typeof programsSchema>['programs'][number];

export const createdSchema = z.object({ id: z.string() });
export const challengeSchema = z.object({ message: z.string(), expires_at: z.string() });
export const codeSchema = z.object({ code: z.string(), expires_at: z.string() });
export const inviteCreatedSchema = codeSchema.extend({ id: z.string() });
export const invitesSchema = z.object({
  invites: z.array(
    z.object({
      id: z.string(),
      role,
      label: z.string(),
      status: z.enum(['pending', 'redeemed', 'awaiting_staff', 'active', 'expired']),
      expires_at: z.string(),
    }),
  ),
});
export type Invite = z.infer<typeof invitesSchema>['invites'][number];

export const invitePreviewSchema = z.object({
  invite_id: z.string(),
  program_title: z.string(),
  sponsor_name: z.string(),
  role,
  status: z.string(),
});
export type InvitePreview = z.infer<typeof invitePreviewSchema>;

/** Tokens come back only when redeeming created a new account. */
export const redeemSchema = z.object({
  invite_id: z.string(),
  access_token: z.string().optional(),
  refresh_token: z.string().optional(),
  expires_at: z.number().optional(),
});
export const walletProofSchema = z.object({ status: z.enum(['active', 'awaiting_staff']) });
export const recoveredSchema = z.object({ recovered: z.literal(true) });
export const passwordChangedSchema = z.object({
  password_changed: z.literal(true),
  access_token: z.string(),
  refresh_token: z.string(),
  expires_at: z.number(),
});

export const activitySchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['chain', 'review']),
      action: z.string(),
      status: z.string(),
      award_id: z.string(),
      award_title: z.string(),
      at: z.string(),
      tx_hash: z.string().nullable(),
      ledger: z.string().nullable(),
      amount_base_units: baseUnits.nullable(),
      direction: z.enum(['in', 'out', 'none']),
    }),
  ),
});
export type ActivityItem = z.infer<typeof activitySchema>['items'][number];

export const caseSchema = z.object({
  id: z.string(),
  kind: z.enum(['DISPUTE', 'REFUND_ESCALATION', 'SUPPORT']),
  status: z.enum(['OPEN', 'IN_REVIEW', 'RESOLVED']),
  award_id: z.string(),
  award_title: z.string(),
  note: z.string(),
  outcome: z.string().nullable(),
  outcome_note: z.string().nullable(),
  opened_by: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type SupportCase = z.infer<typeof caseSchema>;
export const casesSchema = z.object({ cases: z.array(caseSchema) });

export const staffQueueSchema = z.object({
  appointments: z.array(
    z.object({
      id: z.string(),
      program_id: z.string(),
      program_title: z.string(),
      sponsor_name: z.string(),
      username: z.string(),
      label: z.string(),
      public_wallet: z.string(),
      proved_at: z.string(),
      expires_at: z.string(),
    }),
  ),
  cases: z.array(caseSchema),
});
export type StaffQueue = z.infer<typeof staffQueueSchema>;
