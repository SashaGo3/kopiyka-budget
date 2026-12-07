export const LINES_MIN = 132;

export function linesRoom(frame: number, content: number, lines: number, min = LINES_MIN): number {
  return Math.max(min, Math.floor(frame - (content - lines)));
}
