import { answersMatch, pickPositions } from './backup';

test('picks three distinct positions in order, whatever the random source returns', () => {
  for (const random of [() => 0, () => 0.999999, Math.random]) {
    const positions = pickPositions(random);
    expect(new Set(positions).size).toBe(3);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(positions.every((p) => Number.isInteger(p) && p >= 0 && p < 12)).toBe(true);
  }
});

test('every requested word must match, ignoring case and spaces', () => {
  const words = 'a b c d e f g h i j k l'.split(' ');
  expect(answersMatch(words, [2, 6, 10], [' C ', 'g', 'K'])).toBe(true);
  expect(answersMatch(words, [2, 6, 10], ['c', 'g', 'l'])).toBe(false);
  expect(answersMatch(words, [2, 6, 10], ['c', 'g'])).toBe(false);
});
