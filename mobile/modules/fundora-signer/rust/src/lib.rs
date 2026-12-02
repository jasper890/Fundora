//! Testnet-only Stellar signer for the Fundora phone wallet (ADR-0003, ADR-0004).
//!
//! The server prepares every transaction, so it is not trusted here: [`sign_award_call`] signs only the one
//! award-contract call (or deployment) that the preview describes, checking the contract, method, every argument
//! and the authorization tree. Network, token and amount are pinned in this file, and the contract code hash for
//! deployment comes from the app build. Anything else could move the wallet's funds or hand over the account.

use ed25519_dalek::{Signer, SigningKey};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use stellar_strkey::ed25519::{PrivateKey, PublicKey};
use stellar_xdr::{
    AccountId, ContractExecutable, ContractId, ContractIdPreimage, DecoratedSignature, Hash, HashIdPreimage,
    HashIdPreimageContractId, HostFunction, Int128Parts, InvokeContractArgs, Limits, Memo, MuxedAccount,
    OperationBody, Preconditions, ReadXdr, ScAddress, ScSymbol, ScVal, Signature, SignatureHint,
    SorobanAuthorizationEntry, SorobanAuthorizedFunction, SorobanAuthorizedInvocation, SorobanCredentials,
    TransactionEnvelope, Uint256, WriteXdr,
};

mod keys;
pub use keys::{generate, restore, sign_message};

pub const TESTNET_PASSPHRASE: &str = "Test SDF Network ; September 2015";
/// Far above any real Soroban fee for these calls, far below anything that could drain a wallet (10 XLM).
pub const MAX_FEE_STROOPS: u32 = 100_000_000;
pub const MAX_VALIDITY_SECONDS: u64 = 15 * 60;
/// The Testnet Stellar Asset Contract for native XLM, the only token an award may hold.
pub const NATIVE_TOKEN: &str = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
/// Every award is exactly 20 XLM (contracts/award/src/lib.rs `AWARD_AMOUNT`).
pub const AWARD_AMOUNT: u64 = 200_000_000;

const MISSING: &str = "The preview is missing details this action needs.";
const MISMATCH: &str = "The transaction details do not match the preview.";
const EXTRA_AUTH: &str = "The prepared transaction asks for permissions beyond this award action.";

/// The award-contract method each phone-signed action must call (see contracts/award/src/lib.rs).
/// DEPLOY is not a call and is checked separately; EXTEND_TTL stays on the website.
fn method_for(action: &str) -> Option<&'static str> {
    match action {
        "FUND" => Some("fund"),
        "CANCEL" => Some("cancel"),
        "SUBMIT" => Some("submit"),
        "APPROVE" => Some("approve"),
        "REJECT" => Some("reject"),
        "REOPEN" => Some("reopen"),
        "SET_HOLD" => Some("set_hold"),
        "REPLACE_VERIFIER" => Some("replace_verifier"),
        "PAY" => Some("pay"),
        "REFUND" => Some("refund"),
        _ => None,
    }
}

fn public_str(bytes: [u8; 32]) -> String {
    PublicKey(bytes).to_string().as_str().to_owned()
}

/// Encodes the secret as `S…`; only for handing it back to the phone's secure storage.
fn secret_str(bytes: [u8; 32]) -> String {
    PrivateKey(bytes).as_unredacted().to_string().as_str().to_owned()
}

fn refuse(reason: &str) -> String {
    format!("{reason} Nothing was signed.")
}

fn signing_key(secret: &str) -> Result<SigningKey, String> {
    let seed = PrivateKey::from_string(secret).map_err(|_| refuse("The wallet secret is not a valid Stellar key."))?;
    Ok(SigningKey::from_bytes(&seed.0))
}

/// The `G…` address for a secret `S…` key.
pub fn public_key(secret: &str) -> Result<String, String> {
    Ok(public_str(signing_key(secret)?.verifying_key().to_bytes()))
}

/// What the server's preview claims (docs/mobile/REDESIGN_PLAN.md, Interface 1); other fields are ignored.
#[derive(Deserialize)]
struct Preview {
    action: String,
    network_passphrase: String,
    signer: String,
    amount_base_units: String,
    maximum_fee_base_units: String,
    recipient: Option<String>,
    contract_id: Option<String>,
    expected_version: Option<String>,
    evidence_revision: Option<u32>,
    evidence_digest: Option<String>,
    held: Option<bool>,
    new_verifier_wallet: Option<String>,
    token_id: Option<String>,
    deploy: Option<Deploy>,
}

#[derive(Deserialize)]
struct Deploy {
    wasm_hash: String,
    recipient: String,
    verifier: String,
    claim_deadline: String,
    review_deadline: String,
    payout_deadline: String,
}

fn need<T>(value: Option<T>) -> Result<T, String> {
    value.ok_or_else(|| refuse(MISSING))
}

fn hex32(text: &str) -> Option<[u8; 32]> {
    if text.len() != 64 || !text.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let mut out = [0u8; 32];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&text[2 * i..2 * i + 2], 16).ok()?;
    }
    Some(out)
}

fn account(bytes: [u8; 32]) -> ScAddress {
    ScAddress::Account(AccountId(stellar_xdr::PublicKey::PublicKeyTypeEd25519(Uint256(bytes))))
}

fn wallet_arg(address: &str) -> Result<ScVal, String> {
    let key = PublicKey::from_string(address).map_err(|_| refuse(MISMATCH))?;
    Ok(ScVal::Address(account(key.0)))
}

fn contract_address(id: &str) -> Result<ScAddress, String> {
    let contract = stellar_strkey::Contract::from_string(id).map_err(|_| refuse(MISMATCH))?;
    Ok(ScAddress::Contract(ContractId(Hash(contract.0))))
}

fn u64_arg(decimal: &str) -> Result<ScVal, String> {
    decimal.parse().map(ScVal::U64).map_err(|_| refuse(MISMATCH))
}

fn bytes_arg(bytes: [u8; 32]) -> ScVal {
    ScVal::Bytes(stellar_xdr::ScBytes(bytes.to_vec().try_into().expect("32 bytes fit")))
}

fn amount_arg() -> ScVal {
    ScVal::I128(Int128Parts { hi: 0, lo: AWARD_AMOUNT })
}

fn call_of(contract: ScAddress, method: &str, args: Vec<ScVal>) -> InvokeContractArgs {
    InvokeContractArgs {
        contract_address: contract,
        function_name: ScSymbol(method.try_into().expect("method names fit a symbol")),
        args: args.try_into().expect("a few arguments fit"),
    }
}

fn leaf(function: SorobanAuthorizedFunction) -> SorobanAuthorizedInvocation {
    SorobanAuthorizedInvocation { function, sub_invocations: Default::default() }
}

/// No entry, or one source-account entry rooted at exactly `function` whose nested calls are exactly `nested`.
fn authorizes_only(
    auth: &[SorobanAuthorizationEntry],
    function: &SorobanAuthorizedFunction,
    nested: &[SorobanAuthorizedInvocation],
) -> bool {
    match auth {
        [] => true,
        [entry] => {
            matches!(entry.credentials, SorobanCredentials::SourceAccount)
                && entry.root_invocation.function == *function
                && entry.root_invocation.sub_invocations.as_slice() == nested
        }
        _ => false,
    }
}

/// The arguments the action's method must be called with, in contract order.
fn expected_args(preview: &Preview, signer: [u8; 32]) -> Result<Vec<ScVal>, String> {
    let mut args = match preview.action.as_str() {
        "SUBMIT" => {
            let digest = need(preview.evidence_digest.as_deref())?;
            vec![
                ScVal::U32(need(preview.evidence_revision)?),
                bytes_arg(hex32(digest).ok_or_else(|| refuse(MISMATCH))?),
            ]
        }
        // The wallet can only set or clear its own hold.
        "SET_HOLD" => vec![ScVal::Address(account(signer)), ScVal::Bool(need(preview.held)?)],
        "REPLACE_VERIFIER" => vec![wallet_arg(need(preview.new_verifier_wallet.as_deref())?)?],
        _ => vec![],
    };
    args.push(u64_arg(need(preview.expected_version.as_deref())?)?);
    Ok(args)
}

fn check_call(
    preview: &Preview,
    method: &str,
    signer: [u8; 32],
    host: &HostFunction,
    auth: &[SorobanAuthorizationEntry],
) -> Result<(), String> {
    let wrong_method = || refuse(&format!("The prepared transaction does not call \"{method}\"."));
    let HostFunction::InvokeContract(call) = host else { return Err(wrong_method()) };
    if call.function_name.0.as_slice() != method.as_bytes() {
        return Err(wrong_method());
    }
    let contract = contract_address(need(preview.contract_id.as_deref())?)?;
    if call.contract_address != contract {
        return Err(refuse("The prepared transaction calls a different contract than the preview."));
    }
    if call.args.as_slice() != expected_args(preview, signer)?.as_slice() {
        return Err(refuse(MISMATCH));
    }

    let root = SorobanAuthorizedFunction::ContractFn(call.clone());
    // `fund` moves the money: it must carry exactly one 20 XLM transfer from this wallet to this contract.
    let allowed = if preview.action == "FUND" {
        let transfer = call_of(
            contract_address(NATIVE_TOKEN)?,
            "transfer",
            vec![ScVal::Address(account(signer)), ScVal::Address(contract), amount_arg()],
        );
        !auth.is_empty() && authorizes_only(auth, &root, &[leaf(SorobanAuthorizedFunction::ContractFn(transfer))])
    } else {
        authorizes_only(auth, &root, &[])
    };
    if !allowed {
        return Err(refuse(EXTRA_AUTH));
    }
    Ok(())
}

fn check_deploy(
    preview: &Preview,
    app_wasm_hash: &str,
    signer: [u8; 32],
    host: &HostFunction,
    auth: &[SorobanAuthorizationEntry],
) -> Result<(), String> {
    let wasm = hex32(app_wasm_hash).ok_or_else(|| {
        refuse("This app build has no award contract code hash, so it cannot deploy. Deploy on the website.")
    })?;
    let deploy = need(preview.deploy.as_ref())?;
    let HostFunction::CreateContractV2(create) = host else {
        return Err(refuse("The prepared transaction does not deploy an award contract."));
    };
    if hex32(&deploy.wasm_hash) != Some(wasm) || create.executable != ContractExecutable::Wasm(Hash(wasm)) {
        return Err(refuse("The contract code is not the one built into this app."));
    }
    // The salt only picks the new contract's address; the deployer must be this wallet.
    if !matches!(&create.contract_id_preimage, ContractIdPreimage::Address(from) if from.address == account(signer)) {
        return Err(refuse("The prepared deployment is not from your wallet."));
    }
    if preview.recipient.as_ref().is_some_and(|shown| *shown != deploy.recipient) {
        return Err(refuse(MISMATCH));
    }

    let args = create.constructor_args.as_slice();
    let [_, _, _, _, _, award_id, policy_hash, _, _, _] = args else { return Err(refuse(MISMATCH)) };
    // shortcut: the preview carries no award_id or policy_hash, so only their shape is checked; neither moves
    // funds. Add them to the preview if the phone should bind the requirements it shows.
    for commitment in [award_id, policy_hash] {
        if !matches!(commitment, ScVal::Bytes(b) if b.0.len() == 32 && b.0.iter().any(|x| *x != 0)) {
            return Err(refuse(MISMATCH));
        }
    }
    let expected = [
        ScVal::Address(account(signer)),
        wallet_arg(&deploy.verifier)?,
        wallet_arg(&deploy.recipient)?,
        ScVal::Address(contract_address(NATIVE_TOKEN)?),
        amount_arg(),
        award_id.clone(),
        policy_hash.clone(),
        u64_arg(&deploy.claim_deadline)?,
        u64_arg(&deploy.review_deadline)?,
        u64_arg(&deploy.payout_deadline)?,
    ];
    if args != expected.as_slice() {
        return Err(refuse(MISMATCH));
    }

    // The constructor's require_auth is nested under the creation, addressed to the contract being created.
    let id_preimage = HashIdPreimage::ContractId(HashIdPreimageContractId {
        network_id: Hash(network_id()),
        contract_id_preimage: create.contract_id_preimage.clone(),
    })
    .to_xdr(Limits::none())
    .map_err(|_| refuse(MISMATCH))?;
    let new_contract = ScAddress::Contract(ContractId(Hash(Sha256::digest(id_preimage).into())));
    let constructor = leaf(SorobanAuthorizedFunction::ContractFn(call_of(new_contract, "__constructor", args.to_vec())));
    let root = SorobanAuthorizedFunction::CreateContractV2HostFn(create.clone());
    if !authorizes_only(auth, &root, &[constructor]) && !authorizes_only(auth, &root, &[]) {
        return Err(refuse(EXTRA_AUTH));
    }
    Ok(())
}

fn network_id() -> [u8; 32] {
    Sha256::digest(TESTNET_PASSPHRASE.as_bytes()).into()
}

/// Signs `envelope_b64` with `secret` only if it is exactly the award action `preview_json` describes.
/// `app_wasm_hash` is the award contract code hash built into the app (empty if none), used by DEPLOY.
pub fn sign_award_call(
    envelope_b64: &str,
    preview_json: &str,
    app_wasm_hash: &str,
    secret: &str,
    now_seconds: u64,
) -> Result<String, String> {
    let preview: Preview = serde_json::from_str(preview_json).map_err(|_| refuse("The preview could not be read."))?;
    if preview.network_passphrase != TESTNET_PASSPHRASE {
        return Err(refuse("This wallet only signs Stellar Testnet transactions."));
    }
    let key = signing_key(secret)?;
    let signer = PublicKey(key.verifying_key().to_bytes());
    if preview.signer != public_str(signer.0) {
        return Err(refuse("This award expects a different wallet than the one on this phone."));
    }
    let method = method_for(&preview.action);
    if method.is_none() && preview.action != "DEPLOY" {
        return Err(refuse("This action is signed on the web, not on the phone."));
    }
    if preview.amount_base_units != AWARD_AMOUNT.to_string() {
        return Err(refuse("The preview does not show the fixed 20 XLM award."));
    }
    if matches!(preview.action.as_str(), "FUND" | "DEPLOY") && preview.token_id.as_deref() != Some(NATIVE_TOKEN) {
        return Err(refuse("The preview does not use Testnet XLM."));
    }

    let envelope = TransactionEnvelope::from_xdr_base64(envelope_b64, Limits::len(200_000))
        .map_err(|_| refuse("The prepared transaction could not be read."))?;
    // A fee bump or a legacy V0 envelope is never what the server prepares for these actions.
    let TransactionEnvelope::Tx(mut v1) = envelope else {
        return Err(refuse("The prepared transaction does not come from your wallet."));
    };
    let tx = &v1.tx;
    if tx.source_account != MuxedAccount::Ed25519(signer.0.into()) || !v1.signatures.is_empty() {
        return Err(refuse("The prepared transaction does not come from your wallet."));
    }
    // A memo is public chain data the preview never shows.
    if tx.memo != Memo::None {
        return Err(refuse(MISMATCH));
    }

    let single = || refuse("The prepared transaction is not a single award-contract call.");
    let [op] = tx.operations.as_slice() else { return Err(single()) };
    if op.source_account.as_ref().is_some_and(|s| *s != tx.source_account) {
        return Err(single());
    }
    let OperationBody::InvokeHostFunction(invoke) = &op.body else { return Err(single()) };
    match method {
        Some(method) => check_call(&preview, method, signer.0, &invoke.host_function, &invoke.auth)?,
        None => check_deploy(&preview, app_wasm_hash, signer.0, &invoke.host_function, &invoke.auth)?,
    }

    if preview.maximum_fee_base_units != tx.fee.to_string() || tx.fee > MAX_FEE_STROOPS {
        return Err(refuse("The network fee does not match the preview."));
    }
    let max_time = match &tx.cond {
        Preconditions::Time(bounds) => bounds.max_time.0,
        Preconditions::V2(v2) => v2.time_bounds.as_ref().map_or(0, |bounds| bounds.max_time.0),
        Preconditions::None => 0,
    };
    if max_time == 0 || max_time > now_seconds + MAX_VALIDITY_SECONDS {
        return Err(refuse("The transaction has no short expiry."));
    }

    let hash = v1.hash(network_id()).map_err(|_| refuse("The prepared transaction could not be hashed."))?;
    let signature = key.sign(&hash).to_bytes();
    let hint: [u8; 4] = signer.0[28..].try_into().expect("ed25519 keys are 32 bytes");
    let decorated = DecoratedSignature {
        hint: SignatureHint(hint),
        signature: Signature(signature.to_vec().try_into().expect("ed25519 signatures are 64 bytes")),
    };
    v1.signatures = vec![decorated].try_into().expect("one signature fits");
    TransactionEnvelope::Tx(v1)
        .to_xdr_base64(Limits::none())
        .map_err(|_| refuse("The signed transaction could not be encoded."))
}

#[cfg(target_os = "android")]
mod android {
    //! JNI entry points for `expo.modules.fundorasigner.RustSigner` (Kotlin). Results come back as
    //! `ok:<value>` or `err:<message>` so the app shows the Rust message unchanged.
    use jni::objects::{JObject, JString};
    use jni::sys::{jdouble, jstring};
    use jni::JNIEnv;

    fn reply(env: &mut JNIEnv, result: Result<String, String>) -> jstring {
        let text = match result {
            Ok(value) => format!("ok:{value}"),
            Err(message) => format!("err:{message}"),
        };
        env.new_string(text).map(|s| s.into_raw()).unwrap_or(std::ptr::null_mut())
    }

    fn arg(env: &mut JNIEnv, value: &JString) -> String {
        env.get_string(value).map(Into::into).unwrap_or_default()
    }

    #[no_mangle]
    pub extern "system" fn Java_expo_modules_fundorasigner_RustSigner_generate(mut env: JNIEnv, _this: JObject) -> jstring {
        let result = super::generate().map(|(words, secret, public)| format!("{secret}:{public}:{words}"));
        reply(&mut env, result)
    }

    #[no_mangle]
    pub extern "system" fn Java_expo_modules_fundorasigner_RustSigner_restore(
        mut env: JNIEnv,
        _this: JObject,
        words: JString,
    ) -> jstring {
        let words = arg(&mut env, &words);
        let result = super::restore(&words).map(|(secret, public)| format!("{secret}:{public}"));
        reply(&mut env, result)
    }

    #[no_mangle]
    pub extern "system" fn Java_expo_modules_fundorasigner_RustSigner_publicKey(
        mut env: JNIEnv,
        _this: JObject,
        secret: JString,
    ) -> jstring {
        let secret = arg(&mut env, &secret);
        let result = super::public_key(&secret);
        reply(&mut env, result)
    }

    #[no_mangle]
    pub extern "system" fn Java_expo_modules_fundorasigner_RustSigner_signMessage(
        mut env: JNIEnv,
        _this: JObject,
        message: JString,
        secret: JString,
    ) -> jstring {
        let (message, secret) = (arg(&mut env, &message), arg(&mut env, &secret));
        let result = super::sign_message(&message, &secret);
        reply(&mut env, result)
    }

    #[no_mangle]
    pub extern "system" fn Java_expo_modules_fundorasigner_RustSigner_signAwardCall(
        mut env: JNIEnv,
        _this: JObject,
        envelope: JString,
        preview_json: JString,
        wasm_hash: JString,
        now_seconds: jdouble,
        secret: JString,
    ) -> jstring {
        let (envelope, preview_json, wasm_hash, secret) = (
            arg(&mut env, &envelope),
            arg(&mut env, &preview_json),
            arg(&mut env, &wasm_hash),
            arg(&mut env, &secret),
        );
        let result = super::sign_award_call(&envelope, &preview_json, &wasm_hash, &secret, now_seconds as u64);
        reply(&mut env, result)
    }
}

#[cfg(test)]
mod tests;
