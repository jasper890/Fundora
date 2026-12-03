import { activityAmount, combineDateTime, deadlineError, statusLabel, walletState } from './labels';

test('only a confirmed success reads as confirmed', () => {
  expect(statusLabel('chain', 'CONFIRMED_SUCCESS').label).toBe('Confirmed');
  for (const status of ['SIGNED', 'SUBMITTED', 'UNKNOWN', 'CONFIRMED_FAILED', 'ABANDONED', 'SOMETHING_NEW']) {
    expect(statusLabel('chain', status).label).not.toBe('Confirmed');
    expect(statusLabel('chain', status).tone).not.toBe('success');
  }
});

test('amount is signed only when confirmed, and hidden when failed', () => {
  const item = { amount_base_units: '200000000', direction: 'in' as const };
  expect(activityAmount({ ...item, status: 'CONFIRMED_SUCCESS' })).toBe('+20 Testnet XLM');
  expect(activityAmount({ ...item, status: 'UNKNOWN' })).toBe('20 Testnet XLM');
  expect(activityAmount({ ...item, status: 'CONFIRMED_FAILED' })).toBeUndefined();
});

test('a wallet is ready only above the reserve plus what it must send', () => {
  expect(walletState(null).ready).toBe(false);
  expect(walletState(undefined).ready).toBe(false);
  expect(walletState('10000000').ready).toBe(false);
  expect(walletState('10000001').ready).toBe(true);
  expect(walletState('200000000', '200000000').ready).toBe(false);
});

test('deadlines must be in the future and in order', () => {
  const day = (n: number) => new Date(2027, 0, n);
  const now = day(1).getTime();
  expect(deadlineError(day(2), day(3), day(4), now)).toBeNull();
  expect(deadlineError(day(2), day(2), day(4), now)).not.toBeNull();
  expect(deadlineError(day(1), day(3), day(4), now)).not.toBeNull();
  expect(deadlineError(day(2), day(3), undefined, now)).not.toBeNull();
});

test('date and time dialogs combine into one moment', () => {
  expect(combineDateTime(new Date(2027, 4, 6, 1, 1), new Date(2000, 0, 1, 17, 30))).toEqual(new Date(2027, 4, 6, 17, 30));
});
