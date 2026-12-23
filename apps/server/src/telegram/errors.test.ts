import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderError } from '../i18n/errors.js';
import { storedError, UserError } from './errors.js';
import { UnsupportedSourceError } from './link.js';

afterEach(() => vi.restoreAllMocks());

const rpc = (code: string) =>
  Object.assign(new Error(`400: ${code} (caused by channels.GetHistory)`), { errorMessage: code });

describe('storedError', () => {
  it('keeps the code of our own errors, readable in both languages', () => {
    const stored = storedError(new UnsupportedSourceError('empty_link'));

    expect(renderError(stored, 'en')).toBe('The link is empty');
    expect(renderError(stored, 'ru')).toBe('Пустая ссылка');
    expect(new UserError('flood_wait', 5).message).toBe('Telegram asks to wait 5 min');
  });

  it('maps a known Telegram code', () => {
    expect(renderError(storedError(rpc('CHANNEL_PRIVATE')), 'en')).toBe(
      'The group or channel is closed to the reader account.',
    );
  });

  it('keeps only the code of an unknown RPC error', () => {
    expect(renderError(storedError(rpc('SOMETHING_NEW')), 'en')).toBe(
      'Telegram rejected the request (SOMETHING_NEW).',
    );
  });

  it('recognises a username that does not exist', () => {
    const stored = storedError(new Error('No user has "nobody" as username'));
    expect(renderError(stored, 'en')).toBe('There is no such address on Telegram.');
  });

  it('hides anything else and logs it', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const stored = storedError(new Error('connect ECONNREFUSED 10.0.0.5:443'));

    expect(renderError(stored, 'en')).toBe(
      'Could not get a response from Telegram. Try again later.',
    );
    expect(stored).not.toContain('10.0.0.5');
    expect(log).toHaveBeenCalledOnce();
  });
});

describe('renderError', () => {
  it('returns text written by an earlier version unchanged', () => {
    // Such text in the database was written by an earlier, Russian-only version.
    expect(renderError('Источник недоступен', 'en')).toBe('Источник недоступен');
    expect(renderError('["no_such_code",""]', 'en')).toBe('["no_such_code",""]');
  });
});
