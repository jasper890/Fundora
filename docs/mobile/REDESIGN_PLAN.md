# Mobile redesign plan (ADR-0004)

Design: Figma `Ren29wIQzit2WfIRt4kFeg`, page `23:64`. Light and dark (dark is ours; Figma has none). Motion lives in `mobile/src/constants/motion.ts`.

## Work streams and file ownership

Agents work in one checkout. Edit only your files. No git commands, no `supabase db reset`, no EAS, no pushing, no emulator or long-running servers.

| Stream | Owns |
|---|---|
| Signer | `mobile/modules/fundora-signer/`, `mobile/src/lib/wallet/` |
| Server | `supabase/`, `web/` |
| Foundation (lead) | `mobile/src/constants/`, `mobile/src/components/`, `mobile/src/lib/api/`, `mobile/src/lib/format/`, route layouts |
| Screens (phase 2) | one flow each under `mobile/src/app/` and `mobile/src/screens/` |

## Interface 1: chain preview (server produces, signer verifies)

`POST /api/v1/awards/:id/prepare/:action` keeps its response shape and `preview` gains the fields below. Money and 64-bit values are decimal strings, hashes are lowercase hex, addresses are strkeys.

| Field | When |
|---|---|
| `contract_id` | every action except DEPLOY |
| `expected_version` | every action except DEPLOY |
| `evidence_revision`, `evidence_digest` | SUBMIT |
| `held` (boolean) | SET_HOLD |
| `new_verifier_wallet` | REPLACE_VERIFIER |
| `token_id` | FUND, DEPLOY |
| `deploy: { wasm_hash, recipient, verifier, claim_deadline, review_deadline, payout_deadline }` | DEPLOY (deadlines in ledger seconds) |

Existing fields stay: `action`, `network_passphrase`, `signer`, `amount_base_units`, `maximum_fee_base_units`, `mode`, `recipient`.

The signer pins Testnet, the native token contract and 200000000 itself; it never takes those from the server on trust. The app (not the server) supplies the expected Wasm hash.

## Interface 2: wallet module (signer produces, screens consume)

```ts
// mobile/src/lib/wallet/wallet.ts (existing exports keep working)
createWallet(): Promise<{ address: string; words: string[] }>
restoreWallet(words: string[], expectedAddress?: string): Promise<{ address: string }>  // throws if it does not match
revealRecoveryWords(): Promise<string[] | null>   // biometric unlock; null for a pre-phrase wallet
signOperation(unsignedXdr, preview, now?): Promise<string>
signChallenge(message: string): Promise<{ address: string; signature: string }>  // base64
```

SEP-53: the signature is ed25519 over `sha256("Stellar Signed Message:\n" + message)`.

## Interface 3: new or changed HTTP routes (all accept mobile bearer auth)

Errors stay `{ error: { code, message } }`. Every route enforces membership and role server-side.

| Route | Who | Body → result |
|---|---|---|
| `GET /api/v1/session` | signed in | adds `can_create_program`, `is_staff` |
| `GET /api/v1/programs` | signed in | `{ programs: [{ id, title, requirements_text, my_role, claim_deadline, review_deadline, payout_deadline, award_count, award_limit, members: [{ id, username, role, public_wallet, active }] }] }` (wallets of others only for the sponsor) |
| `POST /api/v1/programs`, `POST /api/v1/programs/:id/awards` | sponsor | existing bodies, now bearer too |
| `GET /api/v1/awards/:id` | member | adds `parties: { sponsor, recipient, verifier }` each `{ username, public_wallet }`, `contract_id`, `sponsor_hold`, `verifier_hold`, `version`, `replacement_candidates: [{ member_id, username, public_wallet }]` (sponsor only) |
| `DELETE /api/v1/awards/:id` | sponsor | discard a never-deployed draft |
| `GET /api/v1/activity?award_id=` | member | `{ items: [{ id, kind: "chain"\|"review", action, status, award_id, award_title, at, tx_hash, ledger, amount_base_units, direction: "in"\|"out"\|"none" }] }`, newest first, 50 |
| `GET /api/v1/operations/:id/status` | existing | adds `action, award_id, tx_hash, ledger, created_at` |
| `GET/POST /api/v1/programs/:id/invites` | sponsor | `{ role: "RECIPIENT"\|"VERIFIER", label }` → `{ id, code, expires_at }` (code returned once); list → `{ invites: [{ id, role, label, status, expires_at }] }` |
| `POST /api/v1/invites/:id/reissue` | sponsor | → `{ id, code, expires_at }` |
| `POST /api/v1/invites/preview` | public, throttled | `{ code }` → `{ invite_id, program_title, sponsor_name, role, status }` |
| `POST /api/v1/invites/redeem` | public or signed in, throttled | `{ code, username?, password? }` → tokens (new account) or `{ invite_id }` |
| `POST /api/v1/invites/:id/wallet-challenge` | invitee | → `{ message, expires_at }` |
| `POST /api/v1/invites/:id/wallet-proof` | invitee | `{ public_wallet, signature }` → `{ status: "active"\|"awaiting_staff" }` |
| `POST /api/v1/session/recover` | public, throttled | `{ username, code, new_password }` |
| `POST /api/v1/session/password`, `/logout` | signed in | now bearer too |
| `GET /api/v1/cases`, `GET /api/v1/cases/:id` | own cases; staff all | `{ id, kind: "DISPUTE"\|"REFUND_ESCALATION"\|"SUPPORT", status: "OPEN"\|"IN_REVIEW"\|"RESOLVED", award_id, award_title, note, outcome, opened_by, created_at, updated_at }` |
| `POST /api/v1/cases` | member of the award | `{ award_id, kind, note }`; a DISPUTE review note also opens one |
| `POST /api/v1/cases/:id/outcome` | staff | `{ status, outcome, note }` |
| `GET /api/v1/staff/queue` | staff | pending verifier appointments and open cases |
| `POST /api/v1/staff/invites/:id/confirm` | staff | confirm a verifier appointment |
| `POST /api/v1/staff/sponsors` | staff | `{ username }` → allow creating a first program |
| `POST /api/v1/staff/reset-codes` | staff | `{ username }` → `{ code, expires_at }` |

## Not built, on purpose

Public sign-up, email, Google sign-in, push notifications, budgets beyond the existing 10-award limit, sponsor-to-participant payments, Mainnet, iOS.

## Done means

Web tests, mobile typecheck, lint and Jest, Rust tests, and the new SQL applied inside a rolled-back transaction all pass; then a run on the Android emulator of invite → wallet → deploy → fund → submit → approve → pay against the local FakeRpc server.
