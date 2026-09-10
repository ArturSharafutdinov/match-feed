import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Тестам нужна валидная конфигурация и своя одноразовая база — настоящие
// ключи Telegram не используются, до сети дело не доходит.
process.env.TG_API_ID = '1';
process.env.TG_API_HASH = 'test';
process.env.TG_SESSION = '';
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'match-feed-')), 'test.db');
