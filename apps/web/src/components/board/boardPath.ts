export interface BoardSpaceCoord {
  /** Space number: 0 (START) through 30 (FINISH) */
  index: number;
  /** Horizontal position as percentage of board width (0..100) */
  x: number;
  /** Vertical position as percentage of board height (0..100) */
  y: number;
  /** Milestone spaces (5, 10, 15, 20, 25, 30) render slightly larger with gilded rims */
  isMilestone: boolean;
  /** Optional thematic landmark name for accessible descriptions */
  landmark?: string;
}

/**
 * Hand-calibrated coordinates (percentage of the 3:4 portrait board painting
 * `/assets/board/lantern-trail-board.webp`) for START (0) plus spaces 1–30.
 * Every coordinate sits centered along the painted cobblestone trail from the
 * lantern-lit village archway gate (0) to the Observatory Tower doorway (30).
 */
export const BOARD_PATH_SPACES: readonly BoardSpaceCoord[] = [
  { index: 0, x: 16.2, y: 93.8, isMilestone: false, landmark: 'Lantern Village Gate' },
  { index: 1, x: 23.7, y: 88.6, isMilestone: false },
  { index: 2, x: 33.4, y: 85.4, isMilestone: false },
  { index: 3, x: 43.3, y: 85.4, isMilestone: false },
  { index: 4, x: 53.4, y: 86.6, isMilestone: false },
  { index: 5, x: 63.6, y: 87.4, isMilestone: true, landmark: 'Fable Toadstool Glade' },
  { index: 6, x: 73.7, y: 86.3, isMilestone: false },
  { index: 7, x: 82.1, y: 82.0, isMilestone: false },
  { index: 8, x: 83.3, y: 74.8, isMilestone: false },
  { index: 9, x: 75.8, y: 69.9, isMilestone: false },
  { index: 10, x: 65.7, y: 69.1, isMilestone: true, landmark: 'Hanging Lantern Hollow' },
  { index: 11, x: 55.6, y: 70.3, isMilestone: false },
  { index: 12, x: 45.4, y: 71.4, isMilestone: false },
  { index: 13, x: 35.2, y: 70.8, isMilestone: false },
  { index: 14, x: 26.6, y: 67.1, isMilestone: false },
  { index: 15, x: 32.6, y: 61.7, isMilestone: true, landmark: 'Brookside Approach' },
  { index: 16, x: 41.5, y: 57.8, isMilestone: false },
  { index: 17, x: 50.6, y: 54.4, isMilestone: false, landmark: 'Mossy Stone Bridge' },
  { index: 18, x: 61.5, y: 54.0, isMilestone: false },
  { index: 19, x: 71.4, y: 52.0, isMilestone: false },
  { index: 20, x: 77.5, y: 46.1, isMilestone: true, landmark: 'Crystal Bend' },
  { index: 21, x: 70.6, y: 41.4, isMilestone: false },
  { index: 22, x: 60.8, y: 40.3, isMilestone: false },
  { index: 23, x: 51.0, y: 39.2, isMilestone: false },
  { index: 24, x: 40.5, y: 38.1, isMilestone: false },
  { index: 25, x: 30.2, y: 36.2, isMilestone: true, landmark: 'Waterfall Lamp Post' },
  { index: 26, x: 27.8, y: 30.6, isMilestone: false },
  { index: 27, x: 38.2, y: 27.3, isMilestone: false },
  { index: 28, x: 48.4, y: 26.1, isMilestone: false },
  { index: 29, x: 58.2, y: 23.9, isMilestone: false },
  { index: 30, x: 65.8, y: 18.8, isMilestone: true, landmark: 'Lantern-Keeper Observatory' },
] as const;

export const BOARD_ARTWORK_SRC = '/assets/board/lantern-trail-board.webp';
export const BOARD_VIEWBOX_WIDTH = 900;
export const BOARD_VIEWBOX_HEIGHT = 1200;

/**
 * Generates a smooth SVG polyline/quadratic path string connecting spaces 0..30
 * in the 900x1200 board coordinate space.
 */
export function buildTrailSvgPath(): string {
  const pts = BOARD_PATH_SPACES.map((sp) => ({
    x: (sp.x / 100) * BOARD_VIEWBOX_WIDTH,
    y: (sp.y / 100) * BOARD_VIEWBOX_HEIGHT,
  }));
  if (pts.length < 2) return '';

  const segments: string[] = [`M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`];
  for (let i = 1; i < pts.length - 1; i++) {
    const curr = pts[i]!;
    const next = pts[i + 1]!;
    const midX = (curr.x + next.x) / 2;
    const midY = (curr.y + next.y) / 2;
    segments.push(`Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`);
  }
  const last = pts[pts.length - 1]!;
  segments.push(`L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`);
  return segments.join(' ');
}
