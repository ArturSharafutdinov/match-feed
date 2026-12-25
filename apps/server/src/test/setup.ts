import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Tests need a valid configuration and a throwaway database of their own. No real
// Telegram keys are used, and nothing reaches the network.
process.env.TG_API_ID = '1';
process.env.TG_API_HASH = 'test';
process.env.TG_SESSION = '';
process.env.EXPORT_API = 'true';
process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'match-feed-')), 'test.db');
