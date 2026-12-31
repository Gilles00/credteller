// Small things that every app says in the same way.

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;

/** "borrowers, loans and reports", or with another word than "and". */
export function inARow(words: readonly string[], and = 'and'): string {
  const last = words.at(-1) ?? '';
  return words.length < 2 ? last : `${words.slice(0, -1).join(', ')} ${and} ${last}`;
}

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
