import { getDb } from '../db/index.js';
import { nowSec, type SourceRow, type SourceStatus } from '../db/types.js';
import { getClient } from './client.js';
import { enqueue, floodWaitSeconds } from './queue.js';
import { describeEntity } from './peer.js';
import { parseSourceInput } from './link.js';
import { storedError } from './errors.js';
import { encodeError } from '../i18n/errors.js';

export interface ResolveOutcome {
  status: SourceStatus;
  error: string | null;
}

/**
 * Резолвит источник и сохраняет peer_id + access_hash навсегда.
 *
 * Вызывается один раз при добавлении источника и вручную по кнопке «Повторить».
 * В поллере не используется: `contacts.resolveUsername` лимитирован жёстко и
 * ловит FLOOD_WAIT на десятки минут, поэтому имя резолвится строго один раз.
 */
export async function resolveSource(source: SourceRow): Promise<ResolveOutcome> {
  try {
    const { username } = parseSourceInput(source.input);

    const info = await enqueue(async () => {
      const client = await getClient();
      return describeEntity(await client.getEntity(username));
    });

    getDb()
      .prepare(
        `UPDATE sources
            SET username = ?, tg_peer_id = ?, access_hash = ?, title = ?, kind = ?,
                status = 'ok', last_error = NULL
          WHERE id = ?`,
      )
      .run(username, info.peerId, info.accessHash, info.title, info.kind, source.id);

    return await probeAccess({
      ...source,
      username,
      tg_peer_id: info.peerId,
      access_hash: info.accessHash,
    });
  } catch (error) {
    const seconds = floodWaitSeconds(error);
    const message =
      seconds !== null
        ? encodeError('resolve_flood_wait', String(Math.ceil(seconds / 60)))
        : storedError(error);
    return finish(source.id, 'error', message);
  }
}

/**
 * Пробное чтение. У части публичных групп история закрыта для не-участников —
 * лучше сказать об этом сразу, чем молча ничего не находить.
 */
async function probeAccess(source: SourceRow): Promise<ResolveOutcome> {
  try {
    const messages = await enqueue(async () => {
      const client = await getClient();
      return client.getMessages(source.username as string, { limit: 1 });
    });

    if (messages.length === 0) {
      return finish(source.id, 'needs_join', encodeError('history_closed'));
    }
    return finish(source.id, 'ok', null);
  } catch (error) {
    const seconds = floodWaitSeconds(error);
    if (seconds !== null) {
      // Резолв уже прошёл и сохранён — источник рабочий, просто сейчас пауза.
      return finish(source.id, 'ok', null);
    }
    return finish(source.id, 'needs_join', storedError(error));
  }
}

function finish(id: number, status: SourceStatus, error: string | null): ResolveOutcome {
  getDb()
    .prepare('UPDATE sources SET status = ?, last_error = ?, last_checked_at = ? WHERE id = ?')
    .run(status, error, nowSec(), id);
  return { status, error };
}
