export interface SeatColorSpec {
  id: string;
  label: string;
  base: string;
  rim: string;
  dark: string;
  glow: string;
  contrastText: string;
}

/**
 * 12 clearly distinct painted-wood enamel base colors indexed by player seatIndex.
 * Keeps every player's pawn immediately recognizable even if two players share an avatar.
 */
export const SEAT_COLORS: readonly SeatColorSpec[] = [
  {
    id: 'crimson',
    label: 'Ruby Crimson',
    base: '#C93B4B',
    rim: '#FF9AA5',
    dark: '#751A25',
    glow: 'rgba(201, 59, 75, 0.55)',
    contrastText: '#FFF8F0',
  },
  {
    id: 'sapphire',
    label: 'Royal Sapphire',
    base: '#2B6CB0',
    rim: '#8CC8FF',
    dark: '#163C68',
    glow: 'rgba(43, 108, 176, 0.55)',
    contrastText: '#FFF8F0',
  },
  {
    id: 'emerald',
    label: 'Emerald Jade',
    base: '#1F8A68',
    rim: '#7BE8C2',
    dark: '#0E4C38',
    glow: 'rgba(31, 138, 104, 0.55)',
    contrastText: '#FFF8F0',
  },
  {
    id: 'marigold',
    label: 'Marigold Amber',
    base: '#D98C16',
    rim: '#FFE08A',
    dark: '#7D4D06',
    glow: 'rgba(217, 140, 22, 0.55)',
    contrastText: '#1D1408',
  },
  {
    id: 'amethyst',
    label: 'Amethyst Violet',
    base: '#7F48BC',
    rim: '#CCA6FF',
    dark: '#462270',
    glow: 'rgba(127, 72, 188, 0.55)',
    contrastText: '#FFF8F0',
  },
  {
    id: 'coral',
    label: 'Sunset Coral',
    base: '#E25E2D',
    rim: '#FFB08E',
    dark: '#8A3213',
    glow: 'rgba(226, 94, 45, 0.55)',
    contrastText: '#FFF8F0',
  },
  {
    id: 'lagoon',
    label: 'Lagoon Teal',
    base: '#1593A6',
    rim: '#82EBFA',
    dark: '#0A525E',
    glow: 'rgba(21, 147, 166, 0.55)',
    contrastText: '#FFF8F0',
  },
  {
    id: 'magenta',
    label: 'Roseberry',
    base: '#C43B87',
    rim: '#FF9BD2',
    dark: '#6E1A4A',
    glow: 'rgba(196, 59, 135, 0.55)',
    contrastText: '#FFF8F0',
  },
  {
    id: 'chartreuse',
    label: 'Moss Leaf',
    base: '#6BA129',
    rim: '#C4F47E',
    dark: '#3B5D12',
    glow: 'rgba(107, 161, 41, 0.55)',
    contrastText: '#172208',
  },
  {
    id: 'cerulean',
    label: 'Periwinkle Sky',
    base: '#408CE6',
    rim: '#A8D6FF',
    dark: '#1D4D87',
    glow: 'rgba(64, 140, 230, 0.55)',
    contrastText: '#FFF8F0',
  },
  {
    id: 'copper',
    label: 'Warm Copper',
    base: '#B3783E',
    rim: '#F4CA96',
    dark: '#633F1D',
    glow: 'rgba(179, 120, 62, 0.55)',
    contrastText: '#FFF8F0',
  },
  {
    id: 'plum',
    label: 'Mulberry',
    base: '#8D3A5B',
    rim: '#E89BB9',
    dark: '#4F1B30',
    glow: 'rgba(141, 58, 91, 0.55)',
    contrastText: '#FFF8F0',
  },
] as const;

export function getSeatColor(seatIndex: number): SeatColorSpec {
  const safeIdx = ((Math.floor(seatIndex) % SEAT_COLORS.length) + SEAT_COLORS.length) % SEAT_COLORS.length;
  return SEAT_COLORS[safeIdx]!;
}
