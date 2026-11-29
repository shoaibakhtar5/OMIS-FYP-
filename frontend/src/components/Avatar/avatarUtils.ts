/** Soft background and text color pairs from the wireframes. */
export const PALETTE = ['pine', 'clay', 'slate', 'saffron', 'olive', 'teal'] as const

export function initials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

/** Picks the same color for the same name every time. */
export function colorFor(name: string): (typeof PALETTE)[number] {
  let hash = 0
  for (const char of name) hash = (hash * 7 + char.charCodeAt(0)) % PALETTE.length
  return PALETTE[hash]
}
