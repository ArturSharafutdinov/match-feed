/** Reading and editing .env files. Fifteen lines do not justify a dependency. */

/** The variables of a .env file. A value is read as written, minus surrounding quotes. */
export function parseEnv(text: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values.set(line.slice(0, eq).trim(), value);
  }
  return values;
}

/**
 * The text of a .env file with the given variables set. Comments and other lines
 * stay as they are; a variable the file does not have yet is added at the end.
 */
export function updateEnv(text: string, values: Record<string, string>): string {
  const lines = text.replace(/\n+$/, '').split('\n');
  for (const [key, value] of Object.entries(values)) {
    if (/[\r\n]/.test(value)) throw new Error(`${key} must be a single line`);
    const at = lines.findIndex((line) => line.trimStart().startsWith(`${key}=`));
    if (at === -1) lines.push(`${key}=${value}`);
    else lines[at] = `${key}=${value}`;
  }
  return `${lines.join('\n').replace(/^\n/, '')}\n`;
}
