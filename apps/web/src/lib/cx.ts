/** Склейка имён классов: ложные значения отбрасываются. */
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}
