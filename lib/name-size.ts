// Font size for a first name shown large in the wordmark face (room card, its
// onboarding preview, the chat profile). The name keeps its usual size, capped
// so its longest word still fits on one line of its container: with very large
// text a short name like "Charlie" would otherwise break inside the word.
// Real names in this face measure under 0.6em per letter, so the container
// width is divided by 0.6em per letter of the longest word. The cap never goes
// under 32px: a word too long for one line even there (a 30-letter name) keeps
// wrapping over two lines at that size, as the room card already does
// (tests/match-chat/chat.spec.ts). The parent must be an inline-size container
// (`@container`) for `cqi` to measure it.
export function nameFontSize(name: string, rem: number): string {
  const longest = Math.max(1, ...name.split(/[\s-]+/).map((word) => Array.from(word).length));
  const usual = `${rem}rem`;
  return `max(min(32px, ${usual}), min(${usual}, calc(100cqi / ${+(longest * 0.6).toFixed(2)})))`;
}

// The usual size by total length, unchanged from before the cap.
export function cardNameRem(name: string): number {
  const length = Array.from(name).length;
  return length <= 18 ? 3.25 : length <= 24 ? 2.625 : 2;
}
