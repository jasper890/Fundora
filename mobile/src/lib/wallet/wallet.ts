import * as SecureStore from 'expo-secure-store';

import type { ChainPreview } from '@/lib/api/schemas';

import Signer from '../../../modules/fundora-signer';

const SECRET = 'fundora.wallet_secret';
const WORDS = 'fundora.wallet_words';
const ADDRESS = 'fundora.wallet_address';

// Each read of the secret or the recovery words needs fingerprint or face unlock (both platforms are biometric-only
// here), and no item leaves this device through backups or device transfer.
const guarded: SecureStore.SecureStoreOptions = {
  requireAuthentication: true,
  authenticationPrompt: 'Unlock your Fundora Testnet wallet',
  keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
};
const local: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** Key generation and signing run in Rust (modules/fundora-signer); absent in Expo Go, on iOS and on web. */
export const walletSupported = Signer !== null;

const UNSUPPORTED = 'The phone wallet needs the Fundora Android app build. It is not available in Expo Go or on iOS yet.';
const NO_WALLET = 'There is no wallet on this phone. Create or restore one on the Account tab.';

function signer() {
  if (!Signer) throw new Error(UNSUPPORTED);
  return Signer;
}

/** The Rust signer answers `ok:<value>` or `err:<message>`; its message is shown unchanged. */
function unwrap(result: string): string {
  if (result.startsWith('ok:')) return result.slice(3);
  throw new Error(result.startsWith('err:') ? result.slice(4) : 'The wallet signer failed. Nothing was signed.');
}

/** The public G… address; reading it needs no unlock. */
export const getWalletAddress = () => SecureStore.getItemAsync(ADDRESS, local);

export const canCreateWallet = () => walletSupported && SecureStore.canUseBiometricAuthentication();

async function store(secret: string, address: string, phrase: string) {
  // Address last: until it is written the phone has no wallet and the next attempt overwrites the rest.
  await SecureStore.setItemAsync(WORDS, phrase, guarded);
  await SecureStore.setItemAsync(SECRET, secret, guarded);
  await SecureStore.setItemAsync(ADDRESS, address, local);
}

/** The words are returned once for the backup screen; never log, copy or send them. */
export async function createWallet(): Promise<{ address: string; words: string[] }> {
  const native = signer();
  if (await getWalletAddress()) throw new Error('This phone already has a Fundora wallet.');
  const [secret, address, phrase] = unwrap(native.generate()).split(':');
  await store(secret, address, phrase);
  return { address, words: phrase.split(' ') };
}

/**
 * Stores the wallet that 12 recovery words describe. Refuses words for another address than `expectedAddress`, and
 * never overwrites a different wallet already on this phone.
 */
export async function restoreWallet(words: string[], expectedAddress?: string): Promise<{ address: string }> {
  const native = signer();
  const phrase = words.map((word) => word.trim().toLowerCase()).join(' ');
  const [secret, address] = unwrap(native.restore(phrase)).split(':');
  if (expectedAddress && address !== expectedAddress) {
    throw new Error('These recovery words belong to a different wallet. Nothing was changed.');
  }
  const current = await getWalletAddress();
  if (current && current !== address) {
    throw new Error('This phone already has a different wallet. Delete it before restoring. Nothing was changed.');
  }
  await store(secret, address, phrase);
  return { address };
}

export async function deleteWallet() {
  await SecureStore.deleteItemAsync(SECRET, guarded);
  await SecureStore.deleteItemAsync(WORDS, guarded);
  await SecureStore.deleteItemAsync(ADDRESS, local);
}

async function readGuarded(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key, guarded);
  } catch {
    throw new Error('Wallet unlock was cancelled or failed. Nothing was signed.');
  }
}

async function unlock(): Promise<string> {
  const secret = await readGuarded(SECRET);
  if (secret) return secret;
  // Address without key: biometrics were re-enrolled, or the address came back from a restore without the key.
  if (await getWalletAddress()) {
    throw new Error(
      "This phone's wallet key is no longer available (fingerprint or face unlock changed). Restore it with its 12 recovery words, or delete it, create a new one and link that to your program. Nothing was signed.",
    );
  }
  throw new Error(NO_WALLET);
}

/**
 * The 12 recovery words after a biometric unlock, or null for a wallet created before recovery words existed.
 * Show them only on a screen that blocks screenshots.
 */
export async function revealRecoveryWords(): Promise<string[] | null> {
  if (!(await getWalletAddress())) throw new Error(NO_WALLET);
  const phrase = await readGuarded(WORDS);
  if (phrase) return phrase.split(' ');
  // No words: a lost key must be reported as such, not as an older wallet.
  await unlock();
  return null;
}

/**
 * Proves ownership of the wallet with a SEP-53 message signature, which can never be a transaction.
 * Show the person the message before calling this.
 */
export async function signChallenge(message: string): Promise<{ address: string; signature: string }> {
  const native = signer();
  const secret = await unlock();
  return { address: unwrap(native.publicKey(secret)), signature: unwrap(native.signMessage(message, secret)) };
}

/**
 * Unlocks the wallet (biometric prompt) and returns the signed envelope for /operations/:id/submit.
 * The Rust signer refuses anything but the exact award action the preview describes.
 */
export async function signOperation(unsignedXdr: string, preview: ChainPreview, now = Date.now()): Promise<string> {
  const native = signer();
  const secret = await unlock();
  if (unwrap(native.publicKey(secret)) !== preview.signer) {
    throw new Error('This award expects a different wallet than the one on this phone. Nothing was signed.');
  }
  // A local FakeRpc server prepares placeholder envelopes; it still requires the unlock above.
  if (preview.mode === 'fakerpc') return `SIGNED-${unsignedXdr}`;
  return unwrap(
    native.signAwardCall(
      unsignedXdr,
      JSON.stringify(preview),
      // The contract code DEPLOY may create is fixed by this app build, never by the server.
      process.env.EXPO_PUBLIC_AWARD_WASM_HASH ?? '',
      Math.floor(now / 1000),
      secret,
    ),
  );
}
