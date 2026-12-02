# ADR-0004: build the full Android product design

Status: accepted by the user, 2 December 2026. Testnet only. Supersedes the named parts of ADR-0002 and ADR-0003; everything else in them stands.

## Context

The Figma file "Fundora — Android Product Design" (page "Final · Complete user flows", 98 screens) covers flows the phone app and website did not have. The user asked for all 98 screens plus SQL they can run, and answered the four conflicts with project rules below. The contract (ADR-0001) is unchanged.

## Decisions

1. **The phone signs every award action the design shows:** DEPLOY, FUND, CANCEL, SUBMIT, APPROVE, REJECT, REOPEN, SET_HOLD, REPLACE_VERIFIER, PAY, REFUND (supersedes ADR-0003 decision "SUBMIT, APPROVE and PAY only" and the matching line in Product and Scope). EXTEND_TTL stays on the website.
2. **The Rust signer verifies what it signs, not only the method name:** contract ID, every argument, and for FUND exactly one nested native-Testnet token transfer of 20 XLM from the wallet to that contract. DEPLOY additionally requires the Wasm hash built into the app (`EXPO_PUBLIC_AWARD_WASM_HASH`); without it the phone refuses to deploy and points to the website.
3. **12-word recovery phrase** (BIP-39 English, SEP-0005 path `m/44'/148'/0'`), derived in Rust (supersedes ADR-0003 "no backup or export"). The phrase is shown only after a fingerprint or face unlock, on a screen that blocks screenshots, is never copied to the clipboard, logged or sent anywhere. Wallets created before this change have no phrase; the app says so and offers to replace them.
4. **Accounts by invite code only.** No public sign-up, email, Google sign-in or identity checks. A sponsor invites recipients and verifiers; staff enable first sponsors and confirm verifier appointments; staff issue one-time password reset codes. Codes are stored only as hashes, expire, work once and are rate limited.
5. **Wallet ownership proof:** the invited person signs a one-use challenge with a domain-separated message signature (SEP-53), which can never be a transaction. This is how a phone wallet gets linked without an administrator typing it.
6. **Funding uses Friendbot.** No sponsor-to-participant payments are built; the design's transfer screens become readiness screens.
7. **Support cases** give disputes and refund questions a status and a recorded outcome. Staff see the case note and award title, never evidence files, and have no payment authority.

## Consequences

- A stolen unlocked phone can now move or refund escrow for roles that wallet holds. Biometric unlock per signature remains the control. Acceptable on Testnet only.
- The recovery phrase is a second copy of the key outside the secure store.
- Needs a new Android build; an over-the-air update cannot ship the signer.
- New database tables (`supabase/migrations/20261202090000_mobile_design.sql`). Row-level security stays deny-all; authorization stays in route code.
- Mainnet still needs its own decision, security review and ADR.
