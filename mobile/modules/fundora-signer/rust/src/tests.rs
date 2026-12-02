use super::*;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use ed25519_dalek::{Signature as EdSignature, Verifier, VerifyingKey};
use serde_json::{json, Value};
use stellar_xdr::{
    BumpSequenceOp, CreateContractArgsV2, InvokeHostFunctionOp, Operation, SequenceNumber,
    SorobanAddressCredentials, TimePoint, Transaction, TransactionV1Envelope,
};

// Test-only keys: each seed is one byte repeated. `ME` is 7, verifier 8, recipient 9, replacement verifier 11.
const ME: &str = "GDVEU3DD4KOFECV66VIHWEZOYX4ZKR3WV27L464SIIPOU2IUI3JCZA57";
const VERIFIER: &str = "GAJZR5RMNUNEK7CRXJVEWXZ5XUXWT7FJGILCDDOITF7EC26RPWJ4UVOE";
const RECIPIENT: &str = "GD6ROJBYLKQMOW3E7N4M2YBPUHMZD7PL65VRHRMO24BOVSBV5H3BQRSL";
const NEW_VERIFIER: &str = "GBTL47RTFR5EKMZSXWOQU735WBK7LRPPDIDK3JTNTCZZ7NUBBRDTVSK2";
const CONTRACT: &str = "CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526";
const NEW_CONTRACT: &str = "CAZNMG7QH2JJQVQ4WSSM6MA7UE7ZS7I5ODFPRDM2JN7LWIORRNOJBS3B";
const WASM: &str = "cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd";
const NOW: u64 = 1_795_000_000;
const FEE: &str = "50000";

// Built with the website's @stellar/stellar-sdk 17 using the same operations and ScVal conversions as
// web/lib/chain/live.ts, plus the authorization trees the Soroban 28 host records for the award contract.
const FUND_XDR: &str = "AAAAAgAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAw1AAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABq/YfsAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEAAAAEZnVuZAAAAAEAAAAFAAAAAAAAAAMAAAABAAAAAAAAAAAAAAABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEAAAAEZnVuZAAAAAEAAAAFAAAAAAAAAAMAAAABAAAAAAAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQAAAAh0cmFuc2ZlcgAAAAMAAAASAAAAAAAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAABIAAAABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEAAAAKAAAAAAAAAAAAAAAAC+vCAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwuwAAAAA";
const CANCEL_XDR: &str = "AAAAAgAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAw1AAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABq/YfsAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEAAAAGY2FuY2VsAAAAAAABAAAABQAAAAAAAAADAAAAAQAAAAAAAAAAAAAAAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAAAABmNhbmNlbAAAAAAAAQAAAAUAAAAAAAAAAwAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwuwAAAAA";
const SUBMIT_XDR: &str = "AAAAAgAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAw1AAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABq/YfsAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEAAAAGc3VibWl0AAAAAAADAAAAAwAAAAIAAAANAAAAIKurq6urq6urq6urq6urq6urq6urq6urq6urq6urq6urAAAABQAAAAAAAAADAAAAAQAAAAAAAAAAAAAAAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAAAABnN1Ym1pdAAAAAAAAwAAAAMAAAACAAAADQAAACCrq6urq6urq6urq6urq6urq6urq6urq6urq6urq6urqwAAAAUAAAAAAAAAAwAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwuwAAAAA";
const APPROVE_XDR: &str = "AAAAAgAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAw1AAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABq/YfsAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEAAAAHYXBwcm92ZQAAAAABAAAABQAAAAAAAAADAAAAAQAAAAAAAAAAAAAAAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAAAAB2FwcHJvdmUAAAAAAQAAAAUAAAAAAAAAAwAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwuwAAAAA";
const REJECT_XDR: &str = "AAAAAgAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAw1AAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABq/YfsAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEAAAAGcmVqZWN0AAAAAAABAAAABQAAAAAAAAADAAAAAQAAAAAAAAAAAAAAAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAAAABnJlamVjdAAAAAAAAQAAAAUAAAAAAAAAAwAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwuwAAAAA";
const REOPEN_XDR: &str = "AAAAAgAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAw1AAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABq/YfsAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEAAAAGcmVvcGVuAAAAAAABAAAABQAAAAAAAAADAAAAAQAAAAAAAAAAAAAAAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAAAABnJlb3BlbgAAAAAAAQAAAAUAAAAAAAAAAwAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwuwAAAAA";
const SET_HOLD_XDR: &str = "AAAAAgAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAw1AAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABq/YfsAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEAAAAIc2V0X2hvbGQAAAADAAAAEgAAAAAAAAAA6kpsY+KcUgq+9VB7Ey7F+ZVHdq6+vnuSQh7qaRRG0iwAAAAAAAAAAQAAAAUAAAAAAAAAAwAAAAEAAAAAAAAAAAAAAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQAAAAhzZXRfaG9sZAAAAAMAAAASAAAAAAAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAAAAAAAABAAAABQAAAAAAAAADAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADC7AAAAAA=";
const REPLACE_VERIFIER_XDR: &str = "AAAAAgAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAw1AAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABq/YfsAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEAAAAQcmVwbGFjZV92ZXJpZmllcgAAAAIAAAASAAAAAAAAAABmvn4zLHpFMzK9nQp/fbBV9cXvGgatpm2Ys5+2gQxHOgAAAAUAAAAAAAAAAwAAAAEAAAAAAAAAAAAAAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQAAABByZXBsYWNlX3ZlcmlmaWVyAAAAAgAAABIAAAAAAAAAAGa+fjMsekUzMr2dCn99sFX1xe8aBq2mbZizn7aBDEc6AAAABQAAAAAAAAADAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADC7AAAAAA=";
const PAY_XDR: &str = "AAAAAgAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAw1AAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABq/YfsAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEAAAADcGF5AAAAAAEAAAAFAAAAAAAAAAMAAAABAAAAAAAAAAAAAAABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEAAAADcGF5AAAAAAEAAAAFAAAAAAAAAAMAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMLsAAAAAA==";
const REFUND_XDR: &str = "AAAAAgAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAw1AAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABq/YfsAAAAAAAAAAEAAAAAAAAAGAAAAAAAAAABAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEAAAAGcmVmdW5kAAAAAAABAAAABQAAAAAAAAADAAAAAQAAAAAAAAAAAAAAAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAAAABnJlZnVuZAAAAAAAAQAAAAUAAAAAAAAAAwAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwuwAAAAA";
const DEPLOY_XDR: &str = "AAAAAgAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAw1AAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABq/YfsAAAAAAAAAAEAAAAAAAAAGAAAAAMAAAAAAAAAAAAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAAAAAM3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3NAAAACgAAABIAAAAAAAAAAOpKbGPinFIKvvVQexMuxfmVR3auvr57kkIe6mkURtIsAAAAEgAAAAAAAAAAE5j2LG0aRXxRumpLXz29L2n8qTIWIY3ImX5Ba9F9k8oAAAASAAAAAAAAAAD9FyQ4WqDHW2T7eM1gL6HZkf3r92sTxY7XAurINen2GAAAABIAAAAB15KLcsJwPM/q9+uf9O9NUEpVqLl5/JtFDqLIQrTRzmEAAAAKAAAAAAAAAAAAAAAAC+vCAAAAAA0AAAAgEREREREREREREREREREREREREREREREREREREREREREAAAANAAAAICIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiAAAABQAAAABrSdIAAAAABQAAAABrS1igAAAABQAAAABrTN9AAAAAAQAAAAAAAAACAAAAAAAAAAAAAAAA6kpsY+KcUgq+9VB7Ey7F+ZVHdq6+vnuSQh7qaRRG0iwDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwAAAADNzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3Nzc3NzQAAAAoAAAASAAAAAAAAAADqSmxj4pxSCr71UHsTLsX5lUd2rr6+e5JCHuppFEbSLAAAABIAAAAAAAAAABOY9ixtGkV8UbpqS189vS9p/KkyFiGNyJl+QWvRfZPKAAAAEgAAAAAAAAAA/RckOFqgx1tk+3jNYC+h2ZH96/drE8WO1wLqyDXp9hgAAAASAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAACgAAAAAAAAAAAAAAAAvrwgAAAAANAAAAIBERERERERERERERERERERERERERERERERERERERERERAAAADQAAACAiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIgAAAAUAAAAAa0nSAAAAAAUAAAAAa0tYoAAAAAUAAAAAa0zfQAAAAAEAAAAAAAAAATLWG/A+kphWHLSkzzAfoT+ZfR1wyviNmkt+uyHRi1yQAAAADV9fY29uc3RydWN0b3IAAAAAAAAKAAAAEgAAAAAAAAAA6kpsY+KcUgq+9VB7Ey7F+ZVHdq6+vnuSQh7qaRRG0iwAAAASAAAAAAAAAAATmPYsbRpFfFG6aktfPb0vafypMhYhjciZfkFr0X2TygAAABIAAAAAAAAAAP0XJDhaoMdbZPt4zWAvodmR/ev3axPFjtcC6sg16fYYAAAAEgAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQAAAAoAAAAAAAAAAAAAAAAL68IAAAAADQAAACAREREREREREREREREREREREREREREREREREREREREREQAAAA0AAAAgIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIAAAAFAAAAAGtJ0gAAAAAFAAAAAGtLWKAAAAAFAAAAAGtM30AAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMLsAAAAAA==";

const ALL: [(&str, &str); 11] = [
    ("FUND", FUND_XDR),
    ("CANCEL", CANCEL_XDR),
    ("SUBMIT", SUBMIT_XDR),
    ("APPROVE", APPROVE_XDR),
    ("REJECT", REJECT_XDR),
    ("REOPEN", REOPEN_XDR),
    ("SET_HOLD", SET_HOLD_XDR),
    ("REPLACE_VERIFIER", REPLACE_VERIFIER_XDR),
    ("PAY", PAY_XDR),
    ("REFUND", REFUND_XDR),
    ("DEPLOY", DEPLOY_XDR),
];

fn secret(fill: u8) -> String {
    secret_str([fill; 32])
}

fn fixture(action: &str) -> &'static str {
    ALL.iter().find(|(name, _)| *name == action).unwrap().1
}

/// The preview the server sends for each fixture (docs/mobile/REDESIGN_PLAN.md, Interface 1).
fn preview(action: &str) -> Value {
    let mut preview = json!({
        "action": action,
        "network_passphrase": TESTNET_PASSPHRASE,
        "signer": ME,
        "recipient": RECIPIENT,
        "amount_base_units": "200000000",
        "maximum_fee_base_units": FEE,
        "mode": "live",
        "new_verifier_wallet": null,
        "evidence_revision": null,
        "evidence_digest": null,
        "expected_version": null,
    });
    if action == "DEPLOY" {
        preview["token_id"] = json!(NATIVE_TOKEN);
        preview["deploy"] = json!({
            "wasm_hash": WASM,
            "recipient": RECIPIENT,
            "verifier": VERIFIER,
            "claim_deadline": "1800000000",
            "review_deadline": "1800100000",
            "payout_deadline": "1800200000",
        });
        return preview;
    }
    preview["contract_id"] = json!(CONTRACT);
    preview["expected_version"] = json!("3");
    match action {
        "FUND" => preview["token_id"] = json!(NATIVE_TOKEN),
        "SUBMIT" => {
            preview["evidence_revision"] = json!(2);
            preview["evidence_digest"] = json!("ab".repeat(32));
        }
        "SET_HOLD" => preview["held"] = json!(true),
        "REPLACE_VERIFIER" => preview["new_verifier_wallet"] = json!(NEW_VERIFIER),
        _ => {}
    }
    preview
}

/// Every action that is a contract call (all but DEPLOY).
fn calls() -> impl Iterator<Item = (&'static str, &'static str)> {
    ALL.into_iter().filter(|(action, _)| *action != "DEPLOY")
}

fn sign_with(xdr: &str, preview: &Value) -> Result<String, String> {
    sign_award_call(xdr, &preview.to_string(), WASM, &secret(7), NOW)
}

fn refused(xdr: &str, preview: &Value, reason: &str) {
    let err = sign_with(xdr, preview).expect_err(reason);
    assert!(err.contains(reason) && err.ends_with("Nothing was signed."), "wanted {reason:?}, got {err:?}");
}

fn decode(xdr: &str) -> Transaction {
    let TransactionEnvelope::Tx(v1) = TransactionEnvelope::from_xdr_base64(xdr, Limits::none()).unwrap() else { panic!() };
    v1.tx
}

fn invoke_of(xdr: &str) -> InvokeHostFunctionOp {
    let OperationBody::InvokeHostFunction(invoke) = decode(xdr).operations[0].body.clone() else { panic!() };
    invoke
}

fn tampered(action: &str, change: impl FnOnce(&mut Transaction)) -> String {
    let mut tx = decode(fixture(action));
    change(&mut tx);
    TransactionEnvelope::Tx(TransactionV1Envelope { tx, signatures: Default::default() })
        .to_xdr_base64(Limits::none())
        .unwrap()
}

fn tampered_invoke(action: &str, change: impl FnOnce(&mut InvokeHostFunctionOp)) -> String {
    tampered(action, |tx| {
        let mut operations = tx.operations.to_vec();
        let OperationBody::InvokeHostFunction(invoke) = &mut operations[0].body else { panic!() };
        change(invoke);
        tx.operations = operations.try_into().unwrap();
    })
}

fn with_args(call: &mut InvokeContractArgs, change: impl FnOnce(&mut Vec<ScVal>)) {
    let mut args = call.args.to_vec();
    change(&mut args);
    call.args = args.try_into().unwrap();
}

/// Changes the arguments in the operation and in its authorization, as a lying server would.
fn tampered_args(action: &str, change: impl FnOnce(&mut Vec<ScVal>)) -> String {
    tampered_invoke(action, |invoke| {
        let HostFunction::InvokeContract(call) = &mut invoke.host_function else { panic!() };
        with_args(call, change);
        let mut auth = invoke.auth.to_vec();
        auth[0].root_invocation.function = SorobanAuthorizedFunction::ContractFn(call.clone());
        invoke.auth = auth.try_into().unwrap();
    })
}

fn tampered_auth(action: &str, change: impl FnOnce(&mut Vec<SorobanAuthorizationEntry>)) -> String {
    tampered_invoke(action, |invoke| {
        let mut auth = invoke.auth.to_vec();
        change(&mut auth);
        invoke.auth = auth.try_into().unwrap();
    })
}

fn subs(node: &mut SorobanAuthorizedInvocation, change: impl FnOnce(&mut Vec<SorobanAuthorizedInvocation>)) {
    let mut list = node.sub_invocations.to_vec();
    change(&mut list);
    node.sub_invocations = list.try_into().unwrap();
}

fn other_wallet() -> ScVal {
    wallet_arg(NEW_VERIFIER).unwrap()
}

fn transfer_call(contract: &str, method: &str) -> SorobanAuthorizedInvocation {
    leaf(SorobanAuthorizedFunction::ContractFn(call_of(contract_address(contract).unwrap(), method, vec![])))
}

/// The signature in a signed envelope, checked against the Testnet transaction hash.
fn verifies(signed_b64: &str, signer_fill: u8) -> bool {
    let TransactionEnvelope::Tx(v1) = TransactionEnvelope::from_xdr_base64(signed_b64, Limits::none()).unwrap() else {
        return false;
    };
    let hash = v1.hash(network_id()).unwrap();
    let key: VerifyingKey = SigningKey::from_bytes(&[signer_fill; 32]).verifying_key();
    let [sig] = v1.signatures.as_slice() else { return false };
    let bytes: [u8; 64] = sig.signature.0.as_slice().try_into().unwrap();
    key.verify(&hash, &EdSignature::from_bytes(&bytes)).is_ok() && sig.hint.0 == key.to_bytes()[28..]
}

#[test]
fn signs_every_action_exactly_as_the_web_sdk_builds_it() {
    assert_eq!(public_key(&secret(7)).unwrap(), ME);
    for (action, xdr) in ALL {
        let signed = sign_with(xdr, &preview(action)).unwrap_or_else(|e| panic!("{action}: {e}"));
        assert!(verifies(&signed, 7), "{action}");
        assert_eq!(decode(&signed), decode(xdr), "{action} body unchanged");
    }
}

/// Same hash on both sides means a Rust signature is valid for the Stellar network and for the server's checks.
#[test]
fn matches_the_javascript_sdk_hash_and_native_token_id() {
    let TransactionEnvelope::Tx(v1) = TransactionEnvelope::from_xdr_base64(SUBMIT_XDR, Limits::none()).unwrap() else { panic!() };
    let hash: String = v1.hash(network_id()).unwrap().iter().map(|b| format!("{b:02x}")).collect();
    assert_eq!(hash, "69ac6d25967256727f713f449892c9150c9786868c92a6e884f372ae23b6d769");
    assert_eq!(NATIVE_TOKEN, "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC");
}

#[test]
fn refuses_a_call_to_another_contract() {
    for (action, xdr) in calls() {
        let mut other = preview(action);
        other["contract_id"] = json!(NEW_CONTRACT);
        refused(xdr, &other, "different contract");
    }
}

#[test]
fn refuses_a_different_method_for_every_action() {
    for (action, _) in calls() {
        let other = if action == "CANCEL" { "PAY" } else { "CANCEL" };
        refused(fixture(other), &preview(action), "does not call");
        refused(DEPLOY_XDR, &preview(action), "does not call");
    }
    refused(PAY_XDR, &preview("DEPLOY"), "does not deploy");
}

#[test]
fn refuses_any_changed_missing_or_extra_argument() {
    for (action, xdr) in calls() {
        let HostFunction::InvokeContract(call) = invoke_of(xdr).host_function else { panic!() };
        for index in 0..call.args.len() {
            // Void is the wrong type for every position.
            refused(&tampered_args(action, |a| a[index] = ScVal::Void), &preview(action), "do not match");
        }
        refused(&tampered_args(action, |a| a.push(ScVal::U64(3))), &preview(action), "do not match");
        refused(&tampered_args(action, |a| drop(a.pop())), &preview(action), "do not match");
        refused(&tampered_args(action, |a| *a.last_mut().unwrap() = ScVal::U64(4)), &preview(action), "do not match");
    }
    refused(&tampered_args("SUBMIT", |a| a[0] = ScVal::U32(3)), &preview("SUBMIT"), "do not match");
    refused(&tampered_args("SUBMIT", |a| a[1] = bytes_arg([9; 32])), &preview("SUBMIT"), "do not match");
    refused(&tampered_args("SET_HOLD", |a| a[0] = other_wallet()), &preview("SET_HOLD"), "do not match");
    refused(&tampered_args("SET_HOLD", |a| a[1] = ScVal::Bool(false)), &preview("SET_HOLD"), "do not match");
    let swapped = tampered_args("REPLACE_VERIFIER", |a| a[0] = wallet_arg(RECIPIENT).unwrap());
    refused(&swapped, &preview("REPLACE_VERIFIER"), "do not match");
}

#[test]
fn refuses_a_preview_missing_a_field_the_action_needs() {
    for (action, field) in [
        ("PAY", "contract_id"),
        ("PAY", "expected_version"),
        ("SUBMIT", "evidence_revision"),
        ("SUBMIT", "evidence_digest"),
        ("SET_HOLD", "held"),
        ("REPLACE_VERIFIER", "new_verifier_wallet"),
        ("DEPLOY", "deploy"),
    ] {
        let mut short = preview(action);
        short.as_object_mut().unwrap().remove(field);
        refused(fixture(action), &short, "missing details");
    }
    // 64-bit values are decimal strings.
    let mut numeric = preview("PAY");
    numeric["expected_version"] = json!(3);
    refused(PAY_XDR, &numeric, "preview could not be read");
}

#[test]
fn refuses_auth_beyond_the_call() {
    for (action, xdr) in ALL {
        let original = invoke_of(xdr).auth[0].clone();
        let expected = preview(action);
        // A second entry would authorize a second use.
        refused(&tampered_auth(action, |a| a.push(original)), &expected, "permissions beyond");
        let other_root = transfer_call(NEW_CONTRACT, "pay");
        refused(&tampered_auth(action, |a| a[0].root_invocation = other_root), &expected, "permissions beyond");
        let extra = transfer_call(NATIVE_TOKEN, "transfer");
        let more = tampered_auth(action, |a| subs(&mut a[0].root_invocation, |s| s.push(extra)));
        refused(&more, &expected, "permissions beyond");
        let delegated = SorobanCredentials::Address(SorobanAddressCredentials {
            address: account([7; 32]),
            nonce: 1,
            signature_expiration_ledger: 100,
            signature: ScVal::Void,
        });
        refused(&tampered_auth(action, |a| a[0].credentials = delegated), &expected, "permissions beyond");
    }
}

fn tampered_transfer(change: impl FnOnce(&mut InvokeContractArgs)) -> String {
    tampered_auth("FUND", |auth| {
        subs(&mut auth[0].root_invocation, |s| {
            let SorobanAuthorizedFunction::ContractFn(transfer) = &mut s[0].function else { panic!() };
            change(transfer);
        })
    })
}

#[test]
fn fund_allows_only_the_exact_native_transfer_of_20_xlm_to_the_contract() {
    let fund = preview("FUND");
    let cases = [
        tampered_transfer(|t| t.contract_address = contract_address(NEW_CONTRACT).unwrap()),
        tampered_transfer(|t| t.function_name = ScSymbol("approve".try_into().unwrap())),
        tampered_transfer(|t| with_args(t, |a| a[0] = other_wallet())),
        tampered_transfer(|t| with_args(t, |a| a[1] = other_wallet())),
        tampered_transfer(|t| with_args(t, |a| a[2] = ScVal::I128(Int128Parts { hi: 0, lo: 200_000_001 }))),
        tampered_transfer(|t| with_args(t, |a| a[2] = ScVal::I128(Int128Parts { hi: 1, lo: 200_000_000 }))),
        tampered_transfer(|t| with_args(t, |a| a.push(ScVal::Void))),
        // No transfer, no authorization at all, two transfers, and something nested inside the transfer.
        tampered_auth("FUND", |a| subs(&mut a[0].root_invocation, |s| s.clear())),
        tampered_auth("FUND", |a| a.clear()),
        tampered_auth("FUND", |a| subs(&mut a[0].root_invocation, |s| s.push(s[0].clone()))),
        tampered_auth("FUND", |a| {
            subs(&mut a[0].root_invocation, |s| {
                let inner = s[0].clone();
                subs(&mut s[0], |deeper| deeper.push(inner));
            })
        }),
    ];
    for xdr in cases {
        refused(&xdr, &fund, "permissions beyond");
    }
    let mut other_token = fund.clone();
    other_token["token_id"] = json!(NEW_CONTRACT);
    refused(FUND_XDR, &other_token, "does not use Testnet XLM");
    other_token.as_object_mut().unwrap().remove("token_id");
    refused(FUND_XDR, &other_token, "does not use Testnet XLM");
}

/// A deployment changed in the operation and in its authorization root (without the nested constructor entry).
fn tampered_create(change: impl FnOnce(&mut CreateContractArgsV2)) -> String {
    tampered_invoke("DEPLOY", |invoke| {
        let HostFunction::CreateContractV2(create) = &mut invoke.host_function else { panic!() };
        change(create);
        let mut auth = invoke.auth.to_vec();
        auth[0].root_invocation.function = SorobanAuthorizedFunction::CreateContractV2HostFn(create.clone());
        subs(&mut auth[0].root_invocation, |s| s.clear());
        invoke.auth = auth.try_into().unwrap();
    })
}

fn with_ctor_args(change: impl FnOnce(&mut Vec<ScVal>)) -> String {
    tampered_create(|create| {
        let mut args = create.constructor_args.to_vec();
        change(&mut args);
        create.constructor_args = args.try_into().unwrap();
    })
}

#[test]
fn deploy_checks_the_code_the_deployer_and_every_constructor_argument() {
    let deploy = preview("DEPLOY");
    // The helper itself changes nothing that is refused.
    assert!(sign_with(&tampered_create(|_| {}), &deploy).is_ok());

    let wrong = [
        (0, other_wallet()),
        (1, other_wallet()),
        (2, other_wallet()),
        (3, ScVal::Address(contract_address(NEW_CONTRACT).unwrap())),
        (4, ScVal::I128(Int128Parts { hi: 0, lo: 1 })),
        (5, ScVal::Void),
        (5, bytes_arg([0; 32])),
        (6, ScVal::Bytes(stellar_xdr::ScBytes(vec![1u8; 31].try_into().unwrap()))),
        (6, bytes_arg([0; 32])),
        (7, ScVal::U64(1)),
        (8, ScVal::U64(1)),
        (9, ScVal::U64(1)),
    ];
    for (index, value) in wrong {
        refused(&with_ctor_args(|a| a[index] = value), &deploy, "do not match");
    }
    refused(&with_ctor_args(|a| a.push(ScVal::Void)), &deploy, "do not match");
    refused(&with_ctor_args(|a| drop(a.pop())), &deploy, "do not match");

    let other_code = tampered_create(|c| c.executable = ContractExecutable::Wasm(Hash([1; 32])));
    refused(&other_code, &deploy, "not the one built into this app");
    let other_deployer = tampered_create(|c| {
        let ContractIdPreimage::Address(from) = &mut c.contract_id_preimage else { panic!() };
        from.address = account([9; 32]);
    });
    refused(&other_deployer, &deploy, "not from your wallet");

    // The preview the person reads must agree with itself and with the constructor.
    let mut shown_recipient = deploy.clone();
    shown_recipient["recipient"] = json!(NEW_VERIFIER);
    refused(DEPLOY_XDR, &shown_recipient, "do not match");
    for field in ["verifier", "recipient", "claim_deadline", "review_deadline", "payout_deadline"] {
        let mut other = deploy.clone();
        other.as_object_mut().unwrap().remove("recipient");
        other["deploy"][field] = if field.ends_with("deadline") { json!("1") } else { json!(NEW_VERIFIER) };
        refused(DEPLOY_XDR, &other, "do not match");
    }
    let mut other_token = deploy.clone();
    other_token["token_id"] = json!(NEW_CONTRACT);
    refused(DEPLOY_XDR, &other_token, "does not use Testnet XLM");
}

#[test]
fn deploy_trusts_only_the_code_hash_built_into_the_app() {
    let deploy = preview("DEPLOY");
    let sign = |app_hash: &str, preview: &Value| sign_award_call(DEPLOY_XDR, &preview.to_string(), app_hash, &secret(7), NOW);
    for missing in ["", "abc"] {
        assert!(sign(missing, &deploy).unwrap_err().ends_with("Deploy on the website. Nothing was signed."));
    }
    // Server and envelope agree with each other, but not with the app.
    assert!(sign(&"ee".repeat(32), &deploy).unwrap_err().contains("not the one built into this app"));
    let mut preview_lies = deploy.clone();
    preview_lies["deploy"]["wasm_hash"] = json!("ee".repeat(32));
    assert!(sign(WASM, &preview_lies).unwrap_err().contains("not the one built into this app"));
}

#[test]
fn deploy_nests_only_the_constructor_of_the_contract_being_created() {
    let deploy = preview("DEPLOY");
    let nested = |change: &dyn Fn(&mut InvokeContractArgs)| {
        tampered_auth("DEPLOY", |a| {
            subs(&mut a[0].root_invocation, |s| {
                let SorobanAuthorizedFunction::ContractFn(ctor) = &mut s[0].function else { panic!() };
                assert_eq!(ctor.contract_address, contract_address(NEW_CONTRACT).unwrap(), "the JS SDK derives this ID");
                change(ctor);
            })
        })
    };
    refused(&nested(&|c| c.contract_address = contract_address(CONTRACT).unwrap()), &deploy, "permissions beyond");
    refused(&nested(&|c| c.function_name = ScSymbol("transfer".try_into().unwrap())), &deploy, "permissions beyond");
    refused(&nested(&|c| with_args(c, |a| a[1] = other_wallet())), &deploy, "permissions beyond");
    let deeper = tampered_auth("DEPLOY", |a| {
        subs(&mut a[0].root_invocation, |s| {
            let inner = s[0].clone();
            subs(&mut s[0], |d| d.push(inner));
        })
    });
    refused(&deeper, &deploy, "permissions beyond");
}

#[test]
fn refuses_any_network_other_than_testnet_and_a_preview_with_another_amount() {
    let mut mainnet = preview("SUBMIT");
    mainnet["network_passphrase"] = json!("Public Global Stellar Network ; September 2015");
    refused(SUBMIT_XDR, &mainnet, "only signs Stellar Testnet");
    let mut amount = preview("PAY");
    amount["amount_base_units"] = json!("1");
    refused(PAY_XDR, &amount, "fixed 20 XLM");
}

#[test]
fn refuses_another_source_account_or_another_expected_wallet() {
    let source = tampered("SUBMIT", |tx| tx.source_account = MuxedAccount::Ed25519(Uint256([9; 32])));
    refused(&source, &preview("SUBMIT"), "does not come from your wallet");
    let mut other = preview("SUBMIT");
    other["signer"] = json!(VERIFIER);
    refused(SUBMIT_XDR, &other, "different wallet");
}

#[test]
fn refuses_web_only_actions_extra_operations_and_memos() {
    let mut ttl = preview("PAY");
    ttl["action"] = json!("EXTEND_TTL");
    refused(PAY_XDR, &ttl, "signed on the web");
    let two = tampered("PAY", |tx| {
        let mut operations = tx.operations.to_vec();
        operations.push(Operation {
            source_account: None,
            body: OperationBody::BumpSequence(BumpSequenceOp { bump_to: SequenceNumber(99) }),
        });
        tx.operations = operations.try_into().unwrap();
    });
    refused(&two, &preview("PAY"), "single award-contract call");
    refused(&tampered("PAY", |tx| tx.memo = Memo::Id(1)), &preview("PAY"), "do not match");
}

#[test]
fn refuses_a_fee_that_differs_or_is_too_large_and_a_missing_or_long_expiry() {
    let pay = preview("PAY");
    refused(&tampered("PAY", |tx| tx.fee = 60_000), &pay, "fee does not match");
    let mut huge = pay.clone();
    huge["maximum_fee_base_units"] = json!("200000000");
    refused(&tampered("PAY", |tx| tx.fee = 200_000_000), &huge, "fee does not match");
    let expiry = |max_time: u64| {
        tampered("PAY", |tx| {
            let Preconditions::Time(bounds) = &mut tx.cond else { panic!() };
            bounds.max_time = TimePoint(max_time);
        })
    };
    refused(&expiry(0), &pay, "short expiry");
    refused(&expiry(NOW + 3_600), &pay, "short expiry");
}

#[test]
fn refuses_an_invalid_secret_envelope_preview_or_an_already_signed_envelope() {
    let pay = preview("PAY").to_string();
    assert!(sign_award_call(PAY_XDR, &pay, WASM, "not-a-key", NOW).is_err());
    refused("not-xdr", &preview("PAY"), "transaction could not be read");
    assert!(sign_award_call(PAY_XDR, "{", WASM, &secret(7), NOW).unwrap_err().contains("preview could not be read"));
    let signed = sign_with(PAY_XDR, &preview("PAY")).unwrap();
    refused(&signed, &preview("PAY"), "does not come from your wallet");
}

struct Sep5 {
    words: &'static str,
    passphrase: &'static str,
    purpose_coin: &'static str,
    accounts: [(u32, &'static str, &'static str); 3],
}

// Published test cases from stellar-protocol ecosystem/sep-0005.md (accounts 0, 1 and 9 of each).
const SEP5: [Sep5; 5] = [
    Sep5 {
        words: "illness spike retreat truth genius clock brain pass fit cave bargain toe",
        passphrase: "",
        purpose_coin: "e0eec84fe165cd427cb7bc9b6cfdef0555aa1cb6f9043ff1fe986c3c8ddd22e3",
        accounts: [
            (0, "GDRXE2BQUC3AZNPVFSCEZ76NJ3WWL25FYFK6RGZGIEKWE4SOOHSUJUJ6", "SBGWSG6BTNCKCOB3DIFBGCVMUPQFYPA2G4O34RMTB343OYPXU5DJDVMN"),
            (1, "GBAW5XGWORWVFE2XTJYDTLDHXTY2Q2MO73HYCGB3XMFMQ562Q2W2GJQX", "SCEPFFWGAG5P2VX5DHIYK3XEMZYLTYWIPWYEKXFHSK25RVMIUNJ7CTIS"),
            (9, "GBTVYYDIYWGUQUTKX6ZMLGSZGMTESJYJKJWAATGZGITA25ZB6T5REF44", "SCJGVMJ66WAUHQHNLMWDFGY2E72QKSI3XGSBYV6BANDFUFE7VY4XNXXR"),
        ],
    },
    Sep5 {
        words: "resource asthma orphan phone ice canvas fire useful arch jewel impose vague theory cushion top",
        passphrase: "",
        purpose_coin: "2e5d4e6b54a4b96c5e887c9ec92f619a3c134d8b1059dcef15c1a9b228ae3751",
        accounts: [
            (0, "GAVXVW5MCK7Q66RIBWZZKZEDQTRXWCZUP4DIIFXCCENGW2P6W4OA34RH", "SAKS7I2PNDBE5SJSUSU2XLJ7K5XJ3V3K4UDFAHMSBQYPOKE247VHAGDB"),
            (1, "GDFCYVCICATX5YPJUDS22KM2GW5QU2KKSPPPT2IC5AQIU6TP3BZSLR5K", "SAZ2H5GLAVWCUWNPQMB6I3OHRI63T2ACUUAWSH7NAGYYPXGIOPLPW3Q4"),
            (9, "GB3C6RRQB3V7EPDXEDJCMTS45LVDLSZQ46PTIGKZUY37DXXEOAKJIWSV", "SDHRG2J34MGDAYHMOVKVJC6LX2QZMCTIKRO5I4JQ6BJQ36KVL6QUTT72"),
        ],
    },
    Sep5 {
        words: "bench hurt jump file august wise shallow faculty impulse spring exact slush thunder author capable act festival slice deposit sauce coconut afford frown better",
        passphrase: "",
        purpose_coin: "df474e0dc2711089b89af6b089aceeb77e73120e9f895bd330a36fa952835ea8",
        accounts: [
            (0, "GC3MMSXBWHL6CPOAVERSJITX7BH76YU252WGLUOM5CJX3E7UCYZBTPJQ", "SAEWIVK3VLNEJ3WEJRZXQGDAS5NVG2BYSYDFRSH4GKVTS5RXNVED5AX7"),
            (1, "GB3MTYFXPBZBUINVG72XR7AQ6P2I32CYSXWNRKJ2PV5H5C7EAM5YYISO", "SBKSABCPDWXDFSZISAVJ5XKVIEWV4M5O3KBRRLSPY3COQI7ZP423FYB4"),
            (9, "GDXOY6HXPIDT2QD352CH7VWX257PHVFR72COWQ74QE3TEV4PK2KCKZX7", "SCPA5OX4EYINOPAUEQCPY6TJMYICUS5M7TVXYKWXR3G5ZRAJXY3C37GF"),
        ],
    },
    Sep5 {
        words: "cable spray genius state float twenty onion head street palace net private method loan turn phrase state blanket interest dry amazing dress blast tube",
        passphrase: "p4ssphr4se",
        purpose_coin: "c83c61dc97d37832f0f20e258c3ba4040a258800fd14abaff124a4dee114b17e",
        accounts: [
            (0, "GDAHPZ2NSYIIHZXM56Y36SBVTV5QKFIZGYMMBHOU53ETUSWTP62B63EQ", "SAFWTGXVS7ELMNCXELFWCFZOPMHUZ5LXNBGUVRCY3FHLFPXK4QPXYP2X"),
            (1, "GDY47CJARRHHL66JH3RJURDYXAMIQ5DMXZLP3TDAUJ6IN2GUOFX4OJOC", "SBQPDFUGLMWJYEYXFRM5TQX3AX2BR47WKI4FDS7EJQUSEUUVY72MZPJF"),
            (9, "GBOSMFQYKWFDHJWCMCZSMGUMWCZOM4KFMXXS64INDHVCJ2A2JAABCYRR", "SDXDYPDNRMGOF25AWYYKPHFAD3M54IT7LCLG7RWTGR3TS32A4HTUXNOS"),
        ],
    },
    Sep5 {
        words: "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
        passphrase: "",
        purpose_coin: "03df7921b4f789040e361d07d5e4eddad277c376350d7b5d585400a0ef18f2f5",
        accounts: [
            (0, "GB3JDWCQJCWMJ3IILWIGDTQJJC5567PGVEVXSCVPEQOTDN64VJBDQBYX", "SBUV3MRWKNS6AYKZ6E6MOUVF2OYMON3MIUASWL3JLY5E3ISDJFELYBRZ"),
            (1, "GDVSYYTUAJ3ACHTPQNSTQBDQ4LDHQCMNY4FCEQH5TJUMSSLWQSTG42MV", "SCHDCVCWGAKGIMTORV6K5DYYV3BY4WG3RA4M6MCBGJLHUCWU2MC6DL66"),
            (9, "GAKFARYSPI33KUJE7HYLT47DCX2PFWJ77W3LZMRBPSGPGYPMSDBE7W7X", "SALJ5LPBTXCFML2CQ7ORP7WJNJOZSVBVRQAAODMVHMUF4P4XXFZB7MKY"),
        ],
    },
];

#[test]
fn derives_the_published_sep_0005_keys() {
    for case in &SEP5 {
        let seed = bip39::Mnemonic::parse_in_normalized(bip39::Language::English, case.words)
            .unwrap()
            .to_seed_normalized(case.passphrase);
        let hex: String = keys::derive(&seed, &[44, 148]).iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(hex, case.purpose_coin);
        for (index, public, private) in case.accounts {
            let key = SigningKey::from_bytes(&keys::derive(&seed, &[44, 148, index]));
            assert_eq!(public_str(key.verifying_key().to_bytes()), public);
            assert_eq!(secret_str(key.to_bytes()), private);
        }
        // The app path itself: 12 words, no passphrase, account 0.
        if case.words.split(' ').count() == 12 {
            let (_, public, private) = case.accounts[0];
            assert_eq!(restore(case.words).unwrap(), (private.to_string(), public.to_string()));
        }
    }
}

#[test]
fn generates_twelve_words_that_restore_the_same_wallet() {
    let (words, secret, public) = generate().unwrap();
    assert_eq!(words.split(' ').count(), 12);
    assert!(secret.starts_with('S') && public.starts_with('G'));
    assert_eq!(public_key(&secret).unwrap(), public);
    assert_eq!(restore(&words).unwrap(), (secret.clone(), public.clone()));
    let messy = format!("  {}\n", words.to_uppercase().replace(' ', "   "));
    assert_eq!(restore(&messy).unwrap().1, public);
    assert_ne!(generate().unwrap().1, secret, "two wallets never share a key");
}

#[test]
fn restore_rejects_bad_words_without_repeating_them() {
    let bad_checksum = "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon";
    let unknown = "zzzz abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
    // The last one is valid BIP-39, but 24 words (SEP-0005 test 3).
    for phrase in [bad_checksum, unknown, "abandon about", "", SEP5[2].words] {
        let err = restore(phrase).unwrap_err();
        assert!(err.starts_with("Those are not 12 valid recovery words") && !err.contains("zzzz"), "{err}");
    }
}

// Published test cases from stellar-protocol ecosystem/sep-0053.md.
const SEP53_SECRET: &str = "SAKICEVQLYWGSOJS4WW7HZJWAHZVEEBS527LHK5V4MLJALYKICQCJXMW";

#[test]
fn signs_the_published_sep_0053_messages() {
    assert_eq!(public_key(SEP53_SECRET).unwrap(), "GBXFXNDLV4LSWA4VB7YIL5GBD7BVNR22SGBTDKMO2SBZZHDXSKZYCP7L");
    assert_eq!(
        sign_message("Hello, World!", SEP53_SECRET).unwrap(),
        "fO5dbYhXUhBMhe6kId/cuVq/AfEnHRHEvsP8vXh03M1uLpi5e46yO2Q8rEBzu3feXQewcQE5GArp88u6ePK6BA=="
    );
    assert_eq!(
        sign_message("こんにちは、世界！", SEP53_SECRET).unwrap(),
        "CDU265Xs8y3OWbB/56H9jPgUss5G9A0qFuTqH2zs2YDgTm+++dIfmAEceFqB7bhfN3am59lCtDXrCtwH2k1GBA=="
    );
}

#[test]
fn a_message_signature_is_never_a_transaction_signature() {
    // Even if the "message" is derived from a transaction, the prefix changes what is signed.
    let TransactionEnvelope::Tx(v1) = TransactionEnvelope::from_xdr_base64(FUND_XDR, Limits::none()).unwrap() else { panic!() };
    let hash = v1.hash(network_id()).unwrap();
    let hex: String = hash.iter().map(|b| format!("{b:02x}")).collect();
    let key = SigningKey::from_bytes(&[7; 32]).verifying_key();
    for message in [hex.as_str(), FUND_XDR, TESTNET_PASSPHRASE] {
        let bytes: [u8; 64] = BASE64.decode(sign_message(message, &secret(7)).unwrap()).unwrap().try_into().unwrap();
        assert!(key.verify(&hash, &EdSignature::from_bytes(&bytes)).is_err());
    }
}

#[test]
fn refuses_an_empty_or_oversized_message_and_a_bad_secret() {
    for (message, key) in [(String::new(), secret(7)), ("x".repeat(1025), secret(7)), ("hi".into(), "nope".into())] {
        assert!(sign_message(&message, &key).unwrap_err().ends_with("Nothing was signed."));
    }
}
