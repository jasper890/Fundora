// The signing rules themselves are tested in Rust (modules/fundora-signer/rust/src/tests.rs).
// These tests cover the app side: biometric unlock first, where the key and words are kept, and what Rust is given.
import * as SecureStore from 'expo-secure-store';

import type { ChainPreview } from '@/lib/api/schemas';

import {
  createWallet,
  deleteWallet,
  restoreWallet,
  revealRecoveryWords,
  signChallenge,
  signOperation,
} from './wallet';

jest.mock('../../../modules/fundora-signer', () => ({
  __esModule: true,
  default: {
    generate: jest.fn(),
    restore: jest.fn(),
    publicKey: jest.fn(),
    signMessage: jest.fn(),
    signAwardCall: jest.fn(),
  },
}));
const mockNative = jest.requireMock('../../../modules/fundora-signer').default as Record<
  'generate' | 'restore' | 'publicKey' | 'signMessage' | 'signAwardCall',
  jest.Mock
>;
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
  canUseBiometricAuthentication: () => true,
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 1,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 2,
}));
const getItem = SecureStore.getItemAsync as jest.Mock;
const setItem = SecureStore.setItemAsync as jest.Mock;
const guarded = expect.objectContaining({ requireAuthentication: true });

const WORDS = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
let items: Record<string, string>;

const preview: ChainPreview = {
  action: 'SUBMIT',
  network_passphrase: 'Test SDF Network ; September 2015',
  signer: 'GME',
  amount_base_units: '200000000',
  maximum_fee_base_units: '50000',
  mode: 'live',
};

beforeEach(() => {
  jest.clearAllMocks();
  items = { 'fundora.wallet_secret': 'SSECRET', 'fundora.wallet_address': 'GME', 'fundora.wallet_words': WORDS };
  getItem.mockImplementation(async (key: string) => items[key] ?? null);
  mockNative.publicKey.mockReturnValue('ok:GME');
  mockNative.generate.mockReturnValue(`ok:SSECRET:GME:${WORDS}`);
  mockNative.restore.mockReturnValue('ok:SSECRET:GME');
  process.env.EXPO_PUBLIC_AWARD_WASM_HASH = 'ab'.repeat(32);
});

test('unlocks with biometrics, then hands the whole preview and the app code hash to the Rust signer', async () => {
  mockNative.signAwardCall.mockReturnValue('ok:SIGNED_XDR');
  await expect(signOperation('XDR', preview, 1_795_000_000_000)).resolves.toBe('SIGNED_XDR');
  expect(getItem).toHaveBeenCalledWith('fundora.wallet_secret', guarded);
  expect(mockNative.signAwardCall).toHaveBeenCalledWith(
    'XDR',
    JSON.stringify(preview),
    'ab'.repeat(32),
    1_795_000_000,
    'SSECRET',
  );
});

test('passes an empty code hash when the build has none, so Rust refuses to deploy', async () => {
  delete process.env.EXPO_PUBLIC_AWARD_WASM_HASH;
  mockNative.signAwardCall.mockReturnValue('err:Deploy on the website. Nothing was signed.');
  await expect(signOperation('XDR', { ...preview, action: 'DEPLOY' })).rejects.toThrow('Deploy on the website.');
  expect(mockNative.signAwardCall.mock.calls[0][2]).toBe('');
});

test("shows the Rust signer's refusal unchanged", async () => {
  mockNative.signAwardCall.mockReturnValue('err:The network fee does not match the preview. Nothing was signed.');
  await expect(signOperation('XDR', preview)).rejects.toThrow('The network fee does not match the preview.');
});

test('refuses a different wallet and a cancelled unlock before anything is signed', async () => {
  mockNative.publicKey.mockReturnValue('ok:GOTHER');
  await expect(signOperation('XDR', preview)).rejects.toThrow(/different wallet/);
  getItem.mockRejectedValueOnce(new Error('cancelled'));
  await expect(signOperation('XDR', preview)).rejects.toThrow(/cancelled or failed/);
  expect(mockNative.signAwardCall).not.toHaveBeenCalled();
});

test('the local FakeRpc server still needs the unlock but gets no real signature', async () => {
  await expect(signOperation('FAKE-PAY', { ...preview, mode: 'fakerpc' })).resolves.toBe('SIGNED-FAKE-PAY');
  expect(getItem).toHaveBeenCalled();
  expect(mockNative.signAwardCall).not.toHaveBeenCalled();
});

test('a new wallet keeps its words and key behind biometrics and writes the address last', async () => {
  items = {};
  await expect(createWallet()).resolves.toEqual({ address: 'GME', words: WORDS.split(' ') });
  expect(setItem.mock.calls).toEqual([
    ['fundora.wallet_words', WORDS, guarded],
    ['fundora.wallet_secret', 'SSECRET', guarded],
    ['fundora.wallet_address', 'GME', expect.not.objectContaining({ requireAuthentication: true })],
  ]);
});

test('never creates a wallet over an existing one', async () => {
  await expect(createWallet()).rejects.toThrow(/already has/);
  expect(setItem).not.toHaveBeenCalled();
});

test('restores matching words, normalized', async () => {
  items = {};
  const typed = WORDS.split(' ').map((word) => ` ${word.toUpperCase()} `);
  await expect(restoreWallet(typed, 'GME')).resolves.toEqual({ address: 'GME' });
  expect(mockNative.restore).toHaveBeenCalledWith(WORDS);
  expect(setItem).toHaveBeenCalledWith('fundora.wallet_secret', 'SSECRET', guarded);
});

test('restore changes nothing for bad words, an unexpected address or a different wallet on the phone', async () => {
  await expect(restoreWallet(WORDS.split(' '), 'GOTHER')).rejects.toThrow(/different wallet. Nothing was changed/);
  items['fundora.wallet_address'] = 'GOTHER';
  await expect(restoreWallet(WORDS.split(' '))).rejects.toThrow(/Delete it before restoring/);
  mockNative.restore.mockReturnValue('err:Those are not 12 valid recovery words.');
  await expect(restoreWallet(['nope'])).rejects.toThrow(/not 12 valid/);
  expect(setItem).not.toHaveBeenCalled();
});

test('reveals the words only through the biometric read', async () => {
  await expect(revealRecoveryWords()).resolves.toEqual(WORDS.split(' '));
  expect(getItem).toHaveBeenCalledWith('fundora.wallet_words', guarded);
  getItem.mockImplementation(async (key: string) => {
    if (key === 'fundora.wallet_words') throw new Error('cancelled');
    return items[key];
  });
  await expect(revealRecoveryWords()).rejects.toThrow(/cancelled or failed/);
});

test('a wallet from before recovery words has none, and a lost key or missing wallet is reported as such', async () => {
  delete items['fundora.wallet_words'];
  await expect(revealRecoveryWords()).resolves.toBeNull();
  delete items['fundora.wallet_secret'];
  await expect(revealRecoveryWords()).rejects.toThrow(/no longer available/);
  items = {};
  await expect(revealRecoveryWords()).rejects.toThrow(/no wallet/);
});

test('signs a challenge after unlock and reports the signing address', async () => {
  mockNative.signMessage.mockReturnValue('ok:c2ln');
  await expect(signChallenge('prove it')).resolves.toEqual({ address: 'GME', signature: 'c2ln' });
  expect(mockNative.signMessage).toHaveBeenCalledWith('prove it', 'SSECRET');
  getItem.mockRejectedValueOnce(new Error('cancelled'));
  await expect(signChallenge('prove it')).rejects.toThrow(/cancelled or failed/);
  expect(mockNative.signMessage).toHaveBeenCalledTimes(1);
});

test('deleting removes the key, the words and the address', async () => {
  await deleteWallet();
  expect((SecureStore.deleteItemAsync as jest.Mock).mock.calls.map(([key]) => key)).toEqual([
    'fundora.wallet_secret',
    'fundora.wallet_words',
    'fundora.wallet_address',
  ]);
});
