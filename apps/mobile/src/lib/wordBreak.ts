export function breaksMidWord(lines: readonly string[]): boolean {
  for (let i = 0; i < lines.length - 1; i++) {
    const end = lines[i]!.slice(-1);
    const start = lines[i + 1]!.charAt(0);
    if (WORD.test(end) && WORD.test(start)) return true;
  }
  return false;
}

const WORD = /[\p{L}\p{N}ʼ'’]/u;

export const SHRINK_STEPS = [1, 0.92, 0.85, 0.78, 0.72, 0.66, 0.6] as const;
