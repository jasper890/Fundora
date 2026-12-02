package expo.modules.fundorasigner

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JNI bindings to the Rust signer in ../../rust (libfundora_signer.so). */
object RustSigner {
  init {
    System.loadLibrary("fundora_signer")
  }

  external fun generate(): String
  external fun restore(words: String): String
  external fun publicKey(secret: String): String
  external fun signMessage(message: String, secret: String): String
  external fun signAwardCall(
    envelope: String,
    previewJson: String,
    wasmHash: String,
    nowSeconds: Double,
    secret: String,
  ): String
}

class FundoraSignerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FundoraSigner")

    Function("generate") { RustSigner.generate() }

    Function("restore") { words: String -> RustSigner.restore(words) }

    Function("publicKey") { secret: String -> RustSigner.publicKey(secret) }

    Function("signMessage") { message: String, secret: String -> RustSigner.signMessage(message, secret) }

    Function("signAwardCall") {
        envelope: String, previewJson: String, wasmHash: String, nowSeconds: Double, secret: String ->
      RustSigner.signAwardCall(envelope, previewJson, wasmHash, nowSeconds, secret)
    }
  }
}
