import { requireOptionalNativeModule } from 'expo';

/** Every call returns `ok:<value>` or `err:<message>`; the checks live in rust/src. */
type FundoraSigner = {
  /** `ok:<secret S…>:<public G…>:<12 words separated by spaces>`. */
  generate(): string;
  /** `ok:<secret S…>:<public G…>` for 12 recovery words. */
  restore(words: string): string;
  /** `ok:<public G…>`. */
  publicKey(secret: string): string;
  /** `ok:<SEP-53 signature, base64>`; never a transaction signature. */
  signMessage(message: string, secret: string): string;
  /** `ok:<signed envelope, base64 XDR>`. `previewJson` is the server preview; `wasmHash` comes from the app build. */
  signAwardCall(envelope: string, previewJson: string, wasmHash: string, nowSeconds: number, secret: string): string;
};

/** The Rust signer, or null where it is not built: Expo Go, iOS (needs a Mac to build) and web. */
export default requireOptionalNativeModule<FundoraSigner>('FundoraSigner');
