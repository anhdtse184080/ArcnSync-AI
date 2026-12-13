// No '@/' imports here: unit-tested with node --test (styleLook.test.ts).

/** One backdrop set (walls, doors, windows, skirting, floor) per catalog style; 'default' for any other style. */
export type StyleLook = 'japandi' | 'minimalist' | 'scandinavian' | 'industrial' | 'indochine' | 'contemporary' | 'default';

// Japandi first: its name or a longer one may also mention another style ("Japandi Scandinavian").
const NAMES: [RegExp, StyleLook][] = [
  [/japandi|nhật|japan|wabi/i, 'japandi'],
  [/minimal|tối giản/i, 'minimalist'],
  [/scandi|nordic|bắc âu/i, 'scandinavian'],
  [/industrial|công nghiệp/i, 'industrial'],
  [/indochin|đông dương/i, 'indochine'],
  [/contemporary|đương đại/i, 'contemporary'],
];

/** The project's preferred style, by name: the catalog has no fixed codes for styles. */
export function lookOf(styleName: string | null | undefined): StyleLook {
  return NAMES.find(([re]) => styleName && re.test(styleName.normalize('NFC')))?.[1] ?? 'default';
}
