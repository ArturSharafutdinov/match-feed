import { Api } from 'telegram';
import type { SourceRow, SourceKind } from '../db/types.js';
import { UserError } from './errors.js';

export interface PeerInfo {
  peerId: string;
  accessHash: string;
  title: string;
  kind: SourceKind;
}

/**
 * Собирает InputPeer из сохранённых peer_id и access_hash.
 *
 * Это принципиальный момент: `contacts.resolveUsername` лимитирован жёстко, поэтому
 * имя резолвится ровно один раз при добавлении источника, а поллер работает уже
 * только по сохранённой паре id + access_hash.
 */
export function inputPeer(source: SourceRow): Api.InputPeerChannel {
  if (!source.tg_peer_id || !source.access_hash) {
    throw new UserError(`Источник ${source.id} не резолвлен`);
  }
  return new Api.InputPeerChannel({
    channelId: BigInt(source.tg_peer_id) as unknown as bigInt.BigInteger,
    accessHash: BigInt(source.access_hash) as unknown as bigInt.BigInteger,
  });
}

export function describeEntity(entity: unknown): PeerInfo {
  if (!(entity instanceof Api.Channel)) {
    if (entity instanceof Api.User) {
      throw new UserError('Это пользователь, а не группа или канал');
    }
    if (entity instanceof Api.Chat) {
      throw new UserError(
        'Это обычная группа без публичного адреса. Поддерживаются только публичные ' +
          'группы и каналы.',
      );
    }
    throw new UserError('Неизвестный тип источника');
  }

  if (!entity.accessHash) {
    throw new UserError('Telegram не выдал access_hash для источника');
  }

  return {
    peerId: entity.id.toString(),
    accessHash: entity.accessHash.toString(),
    title: entity.title,
    kind: entity.megagroup ? 'supergroup' : 'channel',
  };
}
