import { outcomeBody } from './case';

it('requires an outcome only to resolve, and enforces the server limits', () => {
  expect(outcomeBody(false, ' ', '')).toEqual({ status: 'IN_REVIEW' });
  expect(outcomeBody(true, ' ', 'a note')).toBeNull();
  expect(outcomeBody(true, ' Refund not due ', ' why ')).toEqual({ status: 'RESOLVED', outcome: 'Refund not due', note: 'why' });
  expect(outcomeBody(false, 'x'.repeat(501), '')).toBeNull();
  expect(outcomeBody(false, '', 'x'.repeat(2001))).toBeNull();
});
