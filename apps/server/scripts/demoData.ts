/**
 * The made-up content of the demo instance. Every channel, person and post here
 * is fictional. Posts go through the real matcher, so what the demo shows as a
 * match is what the app would find.
 */
import { createInvite, registerWithInvite, resolveUser } from '../src/auth/users.js';
import { advanceCursor, createConsumer, touchConsumer } from '../src/db/consumers.js';
import { getDb } from '../src/db/index.js';
import { findCrossPostOriginal, insertMatch } from '../src/db/matches.js';
import { addMember } from '../src/db/members.js';
import { addSourceToSet, attachSet, createSourceSet } from '../src/db/sourceSets.js';
import { getBoundSource, linkSource } from '../src/db/sources.js';
import { listKeywords } from '../src/db/keywords.js';
import { getSubscription } from '../src/db/subscriptions.js';
import { nowSec, type DeliveryMode, type SourceKind } from '../src/db/types.js';
import { encodeError } from '../src/i18n/errors.js';
import { matchCompiled } from '../src/matching/matcher.js';
import { buildRuleset, textHash } from '../src/matching/rules.js';

const HOUR = 3600;

interface DemoPost {
  hoursAgo: number;
  text: string;
  sender?: string;
  read?: boolean;
  media?: boolean;
}

interface DemoSource {
  username: string;
  title: string;
  kind: SourceKind;
  posts: DemoPost[];
  /** A source the reader account cannot read yet. */
  needsJoin?: boolean;
}

interface DemoSubscription {
  name: string;
  delivery: DeliveryMode;
  paused?: boolean;
  include: string[];
  require?: string[];
  exclude?: string[];
  sources: DemoSource[];
}

const SUBSCRIPTIONS: DemoSubscription[] = [
  {
    name: 'Game consoles',
    delivery: 'instant',
    include: ['playstation 5', 'ps5', 'xbox series x', 'nintendo switch'],
    exclude: ['broken', 'for parts'],
    sources: [
      {
        username: 'console_deals_demo',
        title: 'Console Deals',
        kind: 'channel',
        posts: [
          {
            hoursAgo: 0.4,
            text: 'PS5 Slim, disc edition, bought in spring. Two controllers and the original box. $380, pickup near the central station.',
            media: true,
          },
          {
            hoursAgo: 7,
            text: 'Nintendo Switch OLED with a carrying case and three games. Screen protector since day one. $240.',
          },
          {
            hoursAgo: 30,
            text: 'Xbox Series X, 1 TB, barely used. Selling because I moved to PC. $350 or best offer.',
            read: true,
          },
        ],
      },
      {
        username: 'retro_swap_demo',
        title: 'Retro Swap Club',
        kind: 'supergroup',
        posts: [
          {
            hoursAgo: 3,
            sender: 'Jordan',
            text: 'Would anyone trade a PlayStation 5 for a mint GameCube collection plus cash? Happy to meet this weekend.',
          },
          {
            hoursAgo: 52,
            sender: 'Robin',
            text: 'Selling my old Nintendo Switch, joy-cons drift a little, price reflects that: $130.',
            read: true,
          },
        ],
      },
      {
        username: 'city_marketplace_demo',
        title: 'City Marketplace',
        kind: 'channel',
        posts: [
          {
            // A repost of the first post: it is merged instead of shown twice.
            hoursAgo: 0.3,
            text: 'PS5 Slim, disc edition, bought in spring. Two controllers and the original box. $380, pickup near the central station.',
          },
        ],
      },
    ],
  },
  {
    name: 'Frontend jobs',
    delivery: 'digest',
    include: ['react', 'typescript', 'vue'],
    require: ['remote'],
    exclude: ['unpaid'],
    sources: [
      {
        username: 'remote_dev_jobs_demo',
        title: 'Remote Dev Jobs',
        kind: 'channel',
        posts: [
          {
            hoursAgo: 1.5,
            text: 'Frontend developer, fully remote. React and TypeScript, product team of six, four-week trial is paid. Write to the address in the pinned post.',
          },
          {
            hoursAgo: 26,
            text: 'We are hiring a Vue developer (remote, EU time zones) to rebuild our booking flow. Six-month contract.',
          },
        ],
      },
      {
        username: 'js_careers_demo',
        title: 'JS Careers',
        kind: 'channel',
        posts: [
          {
            hoursAgo: 5,
            text: 'Remote position: TypeScript engineer for an analytics dashboard. Charts, large tables, a design system from scratch.',
          },
          {
            hoursAgo: 75,
            text: 'Part-time React mentor, remote, a few evenings a week.',
            read: true,
          },
        ],
      },
      {
        username: 'startup_hiring_demo',
        title: 'Startup Hiring',
        kind: 'supergroup',
        needsJoin: true,
        posts: [],
      },
    ],
  },
  {
    name: 'Flats in Lisbon',
    delivery: 'silent',
    paused: true,
    include: ['one bedroom', 'two bedroom'],
    exclude: ['short term'],
    sources: [
      {
        username: 'lisbon_rentals_demo',
        title: 'Lisbon Rentals',
        kind: 'channel',
        posts: [
          {
            hoursAgo: 120,
            text: 'Bright one bedroom flat in Arroios, fourth floor with a lift, available from next month. €1,100.',
            read: true,
          },
        ],
      },
    ],
  },
];

/** Fills an empty database and returns the id of the owner. */
export function seed(): number {
  const db = getDb();
  const person = (id: string, displayName: string) => ({
    telegramUserId: id,
    telegramChatId: id,
    displayName,
    languageCode: 'en',
  });

  const owner = resolveUser(person('1', 'Alex'));
  if (!owner) throw new Error('The demo database is not empty');
  const friend = registerWithInvite(createInvite(owner.id).code, person('2', 'Sam'));
  createInvite(owner.id);

  const now = nowSec();
  const subscriptionIds = new Map<string, number>();
  const sourceIds = new Map<string, number>();
  type Found = Omit<Parameters<typeof insertMatch>[0], 'tgMessageId' | 'link' | 'dupOfMatchId'>;
  const found: (Found & { username: string })[] = [];

  for (const demo of SUBSCRIPTIONS) {
    const subscriptionId = Number(
      db
        .prepare(
          `INSERT INTO subscriptions (user_id, name, enabled, delivery_mode, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(owner.id, demo.name, demo.paused ? 0 : 1, demo.delivery, now).lastInsertRowid,
    );
    subscriptionIds.set(demo.name, subscriptionId);

    const addKeywords = (terms: string[], kind: string) => {
      for (const term of terms) {
        db.prepare(
          'INSERT INTO keywords (subscription_id, term, kind, created_at) VALUES (?, ?, ?, ?)',
        ).run(subscriptionId, term, kind, now);
      }
    };
    addKeywords(demo.include, 'include');
    addKeywords(demo.require ?? [], 'require');
    addKeywords(demo.exclude ?? [], 'exclude');

    for (const source of demo.sources) {
      const sourceId = Number(
        db
          .prepare(
            `INSERT INTO sources
               (input, username, title, kind, status, last_error, last_checked_at,
                next_check_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            `t.me/${source.username}`,
            source.username,
            source.title,
            source.kind,
            source.needsJoin ? 'needs_join' : 'ok',
            source.needsJoin ? encodeError('history_closed') : null,
            now - 90,
            now + 90,
            now,
          ).lastInsertRowid,
      );
      sourceIds.set(source.username, sourceId);

      const bindingId = linkSource(subscriptionId, sourceId, { backfill: false });
      const binding = getBoundSource(bindingId);
      if (!binding) throw new Error('The demo source was not linked');
      const rules = buildRuleset(binding, listKeywords(subscriptionId));

      for (const post of source.posts) {
        const result = matchCompiled(post.text, rules);
        if (!result.matched) throw new Error(`A demo post does not match: ${post.text}`);

        found.push({
          subscriptionId,
          sourceId,
          username: source.username,
          text: post.text,
          textHash: textHash(post.text),
          messageDate: now - Math.round(post.hoursAgo * HOUR),
          matchedTerms: result.terms,
          senderTitle: post.sender ?? null,
          hasMedia: post.media ?? false,
          isRead: post.read,
        });
      }
    }
  }

  // Oldest first, as polling delivers them: ids then grow with the date, and the
  // original of a repost is stored before the repost.
  found.sort((a, b) => a.messageDate - b.messageDate);
  for (const [index, { username, ...match }] of found.entries()) {
    const subscription = getSubscription(match.subscriptionId);
    if (!subscription) throw new Error('The demo subscription is missing');
    const original = findCrossPostOriginal(
      match.subscriptionId,
      match.textHash,
      subscription.dedup_window_hours,
    );
    insertMatch({
      ...match,
      tgMessageId: 1000 + index,
      link: `https://t.me/${username}/${1000 + index}`,
      dupOfMatchId: original?.id ?? null,
    });
  }

  const consoles = subscriptionIds.get('Game consoles');
  const jobs = subscriptionIds.get('Frontend jobs');
  const retro = sourceIds.get('retro_swap_demo');
  const city = sourceIds.get('city_marketplace_demo');
  if (!consoles || !jobs || !retro || !city) throw new Error('The demo data is incomplete');

  const set = createSourceSet(owner.id, 'Local classifieds');
  addSourceToSet(set.id, retro);
  addSourceToSet(set.id, city);
  attachSet(consoles, set.id);

  const subscription = getSubscription(consoles);
  if (subscription && friend) addMember(subscription, friend.id);

  // Another service reading the job posts through the export API.
  const { consumer } = createConsumer(jobs, 'job-radar');
  db.prepare(
    `UPDATE subscription_sources
        SET backfill_pending = 0, backfill_state = 'done', backfill_loaded = 120,
            backfill_reached = ?
      WHERE subscription_id = ?`,
  ).run(now - 30 * 24 * HOUR, jobs);
  const newest = db
    .prepare('SELECT MAX(id) AS id FROM matches WHERE subscription_id = ?')
    .get(jobs) as { id: number };
  advanceCursor(consumer.id, newest.id - 1);
  touchConsumer(consumer);

  return owner.id;
}
