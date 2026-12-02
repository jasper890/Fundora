# fundora-signer

The phone wallet's key generation and signing, written in Rust ([ADR-0003](../../../docs/decisions/0003-built-in-testnet-wallet.md), [ADR-0004](../../../docs/decisions/0004-mobile-full-design.md)). Testnet only.

- `rust/` — the signer crate (`stellar-xdr`, `stellar-strkey`, `ed25519-dalek`, `bip39`). Tests: `npm run test:rust`.
- `android/` — an Expo module (`FundoraSigner`) that loads `libfundora_signer.so` over JNI. Gradle runs `cargo ndk` before each build, for `arm64-v8a` (phones) and `x86_64` (emulator).
- `index.ts` — `null` in Expo Go, on iOS and on web; the app then says the wallet needs the Android build.

## What gets signed

`sign_award_call` takes the prepared envelope, the server preview as JSON ([Interface 1](../../../docs/mobile/REDESIGN_PLAN.md)), the award Wasm hash built into the app (`EXPO_PUBLIC_AWARD_WASM_HASH`) and the secret. The server is not trusted; every refusal ends with "Nothing was signed."

Always: Testnet passphrase, source = this wallet, not already signed, one operation, no memo, fee equal to the preview and at most 10 XLM, expiry within 15 minutes, previewed amount equal to 20 XLM, at most one authorization entry with source-account credentials.

| Action | Method and arguments, in order | Authorization tree |
|---|---|---|
| FUND | `fund(version: u64)` | required: that call, with exactly one nested `transfer(wallet, contract, 200000000: i128)` on the native Testnet token |
| CANCEL, APPROVE, REJECT, REOPEN, PAY, REFUND | `<method>(version)` | that call only |
| SUBMIT | `submit(revision: u32, digest: bytes32, version)` | that call only |
| SET_HOLD | `set_hold(wallet, held: bool, version)` | that call only |
| REPLACE_VERIFIER | `replace_verifier(new_verifier, version)` | that call only |
| DEPLOY | `CreateContractV2`: deployer = wallet, code = app Wasm hash, constructor `(wallet, verifier, recipient, native token, 20 XLM, award_id, policy_hash, claim, review, payout)` | the same creation, with at most the new contract's `__constructor` (same arguments) nested |

Contract ID, version and the other values come from the preview and must match the envelope. The native token and amount are constants in `lib.rs`. EXTEND_TTL is refused (website only).

Limits: the phone cannot check `award_id`, `policy_hash` (the preview has neither; only 32 non-zero bytes is required) or the deploy salt. For calls, the contract ID is only as good as the server's preview; the auth rules cap what a wrong contract could take at one 20 XLM transfer (FUND) plus the fee.

## Recovery words and messages

- New wallets are 12 English BIP-39 words, SEP-0005 account `m/44'/148'/0'`, no BIP-39 passphrase. Tests use the published SEP-0005 and SEP-0053 vectors.
- `sign_message` signs `sha256("Stellar Signed Message:\n" + message)` (SEP-53, at most 1024 bytes). It always adds the prefix, so it cannot produce a transaction signature.
- The secret and the words are kept in `expo-secure-store` behind biometrics (`src/lib/wallet/wallet.ts`). Wallets created earlier have no words and keep signing. The secret is passed to Rust only for the moment of signing.

## Test fixtures

The envelopes in `rust/src/tests.rs` were built with the website's `@stellar/stellar-sdk` 17 the way `web/lib/chain/live.ts` builds them, from test-only seeds. The authorization shapes match what the Soroban 28 host records for `contracts/award`. Rebuild them if the contract's arguments change.

## Build requirements

Rust 1.100 (`rustup`), `rustup target add aarch64-linux-android x86_64-linux-android`, `cargo install cargo-ndk --version 4.1.2 --locked`, and the Android NDK from the Android SDK. EAS Build installs these in the `eas-build-pre-install` hook (`scripts/eas-install-rust.sh`). A signer change needs a new Android build, not an over-the-air update.

iOS is not built yet: it needs a Mac to compile the Rust library for iOS and a Swift wrapper.
