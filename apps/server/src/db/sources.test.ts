import { describe, expect, it } from 'vitest';
import { getDb } from './index.js';
import { linkSource, sourceAudience, unlinkSource, getSource } from './sources.js';
import { addSourceToSet, createSourceSet, sourcesInSet } from './sourceSets.js';

function seed(): void {
  getDb().exec(`
    DELETE FROM source_sets; DELETE FROM sources; DELETE FROM subscriptions; DELETE FROM users;
    INSERT INTO users (id, created_at) VALUES (9, 0), (10, 0), (11, 0);
    INSERT INTO subscriptions (id, user_id, name, created_at) VALUES (1, 9, 'Jobs', 0);
    INSERT INTO subscription_members (subscription_id, user_id, created_at) VALUES (1, 10, 0);
    INSERT INTO sources (id, input, created_at) VALUES (1, 't.me/a', 0);
  `);
}

describe('who hears about a source', () => {
  it('is the owners and members of the subscriptions that have it', () => {
    seed();
    linkSource(1, 1, { backfill: false });

    expect(sourceAudience(1).sort()).toEqual([10, 9].sort());
  });
});

describe('removing a source from its last subscription', () => {
  it('keeps it in the source sets that list it', () => {
    seed();
    const binding = linkSource(1, 1, { backfill: false });
    const set = createSourceSet(9, 'Boards');
    addSourceToSet(set.id, 1);

    unlinkSource(binding);

    expect(sourcesInSet(set.id).map((source) => source.id)).toEqual([1]);
  });

  it('deletes a source that nothing refers to', () => {
    seed();
    unlinkSource(linkSource(1, 1, { backfill: false }));

    expect(getSource(1)).toBeUndefined();
  });
});
