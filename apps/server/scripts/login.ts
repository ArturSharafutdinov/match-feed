/**
 * Разовый вход в Telegram-аккаунт парсера.
 *
 * Номер, код и пароль двухфакторной аутентификации вводятся здесь и никуда не
 * отправляются, кроме самого Telegram. Результат — строка сессии, её нужно
 * положить в .env как TG_SESSION.
 */
import input from 'input';
import { StringSession } from 'telegram/sessions/index.js';
import { createClient } from '../src/telegram/client.js';
import { getConfig } from '../src/config.js';

async function main(): Promise<void> {
  getConfig(); // упадёт с понятным текстом, если не заполнены TG_API_ID / TG_API_HASH

  const client = createClient('');

  console.log('\nВход в Telegram. Используйте отдельный аккаунт парсера, не личный.\n');

  await client.start({
    phoneNumber: () => input.text('Номер телефона (в формате +79991234567): '),
    password: () => input.password('Пароль двухфакторной аутентификации: '),
    phoneCode: () => input.text('Код из Telegram: '),
    onError: (error) => {
      console.error('Ошибка входа:', error.message);
      return Promise.resolve(false);
    },
  });

  const session = (client.session as StringSession).save();
  await client.disconnect();

  console.log('\nГотово. Добавьте строку в .env в корне проекта:\n');
  console.log(`TG_SESSION=${session}\n`);
  console.log('Держите её в секрете: это полный доступ к аккаунту.\n');
  process.exit(0);
}

main().catch((error: Error) => {
  console.error(`\n${error.message}\n`);
  process.exit(1);
});
