import type { QuietHours } from '../db/types.js';

/**
 * Quiet hours. The window is given in hours of server local time and may cross
 * midnight: `{ from: 23, to: 8 }` is the night.
 */
export function parseQuietHours(raw: string | null): QuietHours | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<QuietHours>;
    const from = Number(parsed.from);
    const to = Number(parsed.to);
    if (!isHour(from) || !isHour(to) || from === to) return null;
    return { from, to };
  } catch {
    return null;
  }
}

export function isQuietNow(window: QuietHours | null, at: Date = new Date()): boolean {
  if (!window) return false;
  const hour = at.getHours();
  return window.from < window.to
    ? hour >= window.from && hour < window.to
    : hour >= window.from || hour < window.to;
}

function isHour(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 23;
}
