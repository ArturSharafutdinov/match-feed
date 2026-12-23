import { afterEach, describe, expect, it, vi } from 'vitest';
import { userMessage, UserError } from './errors.js';
import { UnsupportedSourceError } from './link.js';

afterEach(() => vi.restoreAllMocks());

describe('userMessage', () => {
  it('passes our own messages through', () => {
    expect(userMessage(new UserError('Пустая ссылка'))).toBe('Пустая ссылка');
    expect(userMessage(new UnsupportedSourceError('Приватная ссылка'))).toBe('Приватная ссылка');
  });

  it('explains a known Telegram code', () => {
    const error = Object.assign(new Error('400: CHANNEL_PRIVATE (caused by channels.GetHistory)'), {
      errorMessage: 'CHANNEL_PRIVATE',
    });
    expect(userMessage(error)).toBe('Группа или канал закрыты для аккаунта парсера.');
  });

  it('keeps only the code of an unknown RPC error', () => {
    const error = Object.assign(new Error('400: SOMETHING_NEW (caused by messages.Search)'), {
      errorMessage: 'SOMETHING_NEW',
    });
    expect(userMessage(error)).toBe('Telegram отклонил запрос (SOMETHING_NEW).');
  });

  it('recognises a username that does not exist', () => {
    expect(userMessage(new Error('No user has "nobody" as username'))).toBe(
      'Такого адреса в Telegram нет.',
    );
  });

  it('hides anything else and logs it', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const message = userMessage(new Error('connect ECONNREFUSED 10.0.0.5:443'));

    expect(message).toBe('Не удалось получить ответ от Telegram. Попробуйте позже.');
    expect(log).toHaveBeenCalledOnce();
  });
});
