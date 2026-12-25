import { describe, expect, it } from 'vitest';
import { parseEnv, updateEnv } from './envFile.js';

describe('parseEnv', () => {
  it('skips comments and strips quotes', () => {
    const values = parseEnv('# A=1\nB="two"\n\nC= three \nnot a variable\n');
    expect([...values]).toEqual([
      ['B', 'two'],
      ['C', 'three'],
    ]);
  });
});

describe('updateEnv', () => {
  it('replaces a value in place and keeps the comments', () => {
    const text = '# Keys\nTG_API_ID=\nPORT=3001\n';
    expect(updateEnv(text, { TG_API_ID: '42' })).toBe('# Keys\nTG_API_ID=42\nPORT=3001\n');
  });

  it('adds a variable the file does not have, a commented one included', () => {
    expect(updateEnv('# HOST=127.0.0.1\n', { HOST: '0.0.0.0' })).toBe(
      '# HOST=127.0.0.1\nHOST=0.0.0.0\n',
    );
    expect(updateEnv('', { A: '1' })).toBe('A=1\n');
  });

  it('writes a value with “$” literally and refuses a line break', () => {
    expect(updateEnv('A=\n', { A: '$&x' })).toBe('A=$&x\n');
    expect(() => updateEnv('', { A: 'x\nB=1' })).toThrow(/single line/);
  });
});
