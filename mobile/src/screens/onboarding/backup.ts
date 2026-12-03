/** Three different word positions (0 to 11), in reading order, for the backup check. */
export function pickPositions(random: () => number = Math.random): number[] {
  const rest = Array.from({ length: 12 }, (_, i) => i);
  return [0, 1, 2].map(() => rest.splice(Math.floor(random() * rest.length), 1)[0]).sort((a, b) => a - b);
}

export function answersMatch(words: string[], positions: number[], answers: string[]): boolean {
  return positions.every((position, i) => (answers[i] ?? '').trim().toLowerCase() === words[position]);
}
