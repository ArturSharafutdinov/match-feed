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
 * Builds an InputPeer from the stored peer_id and access_hash.
 *
 * This matters: `contacts.resolveUsername` is strictly rate-limited, so a name is
 * resolved exactly once, when the source is added, and the poller works only with
 * the stored id and access_hash.
 */
export function inputPeer(source: SourceRow): Api.InputPeerChannel {
  if (!source.tg_peer_id || !source.access_hash) {
    throw new UserError('source_not_resolved', source.id);
  }
  return new Api.InputPeerChannel({
    channelId: BigInt(source.tg_peer_id) as unknown as bigInt.BigInteger,
    accessHash: BigInt(source.access_hash) as unknown as bigInt.BigInteger,
  });
}

export function describeEntity(entity: unknown): PeerInfo {
  if (!(entity instanceof Api.Channel)) {
    if (entity instanceof Api.User) {
      throw new UserError('is_user');
    }
    if (entity instanceof Api.Chat) {
      throw new UserError('basic_group');
    }
    throw new UserError('unknown_source_kind');
  }

  if (!entity.accessHash) {
    throw new UserError('no_access_hash');
  }

  return {
    peerId: entity.id.toString(),
    accessHash: entity.accessHash.toString(),
    title: entity.title,
    kind: entity.megagroup ? 'supergroup' : 'channel',
  };
}
