import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getConfig, isHttps } from '../config.js';
import {
  createLoginCode,
  destroySession,
  LOGIN_CODE_TTL_SEC,
  redeemLoginCode,
  SESSION_COOKIE,
  SESSION_TTL_SEC,
} from '../auth/session.js';
import { currentUser, requireAdmin } from '../auth/plugin.js';
import {
  createInvite,
  listInvites,
  listUsers,
  revokeInvite,
  setUserLocale,
} from '../auth/users.js';
import { localeFromTag } from '../i18n/locale.js';

const localeBody = z.object({ locale: z.enum(['en', 'ru']) });

const pollQuery = z.object({ code: z.string().trim().min(4).max(10) });

/**
 * Per-IP limits on the two endpoints that need no session.
 *
 * The window for new codes equals the code lifetime, so one address cannot keep
 * more than about twenty codes alive.
 */
export const LOGIN_CODE_LIMIT = { max: 20, timeWindow: LOGIN_CODE_TTL_SEC * 1000 };
/** The login page polls every 2 s, 30 a minute per tab: room for five tabs. */
export const POLL_LIMIT = { max: 150, timeWindow: 60_000 };

export async function authRoutes(app: FastifyInstance): Promise<void> {
  /**
   * Проверка живости для Docker. Намеренно отдельный открытый маршрут:
   * раньше проверка стучалась в /api/stats, и после появления входа контейнер
   * стал считаться нездоровым, потому что получал в ответ 401.
   */
  app.get('/api/health', async () => ({ ok: true }));

  /** Браузер запрашивает код, который пользователь подтвердит в боте. */
  app.post('/api/auth/login-code', { config: { rateLimit: LOGIN_CODE_LIMIT } }, async () => {
    const { code, expiresAt, secret } = createLoginCode();
    return { code, expiresAt, secret, botUsername: getConfig().TG_BOT_USERNAME || null };
  });

  /** Браузер ждёт подтверждения и обменивает код на сессию. */
  app.get('/api/auth/poll', { config: { rateLimit: POLL_LIMIT } }, async (request, reply) => {
    const { code } = pollQuery.parse(request.query);
    // A header rather than the query string, which proxies write to their logs.
    const secret = request.headers['x-login-secret'];
    const result = typeof secret === 'string' ? redeemLoginCode(code, secret) : null;
    if (!result) return { status: 'pending' as const };

    reply.setCookie(SESSION_COOKIE, result.token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_TTL_SEC,
      // На HTTPS кука помечается Secure; локально по HTTP это сделало бы вход
      // невозможным, поэтому флаг зависит от адреса приложения.
      secure: isHttps(),
    });

    return { status: 'ok' as const, user: publicUser(result.user) };
  });

  app.get('/api/auth/me', async (request, reply) => {
    if (!request.user) return reply.code(401).send({ error: 'Требуется вход' });
    return publicUser(request.user);
  });

  app.post('/api/auth/logout', async (request, reply) => {
    destroySession(request.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    reply.code(204);
  });

  /** Приглашения — только для администратора: лимиты парсера общие на всех. */
  app.get('/api/invites', async (request) => {
    requireAdmin(request);
    return { invites: listInvites().map(withLink), users: listUsers().map(publicUser) };
  });

  app.post('/api/invites', async (request, reply) => {
    const admin = requireAdmin(request);
    reply.code(201);
    return withLink(createInvite(admin.id));
  });

  app.delete<{ Params: { code: string } }>('/api/invites/:code', async (request, reply) => {
    requireAdmin(request);
    revokeInvite(request.params.code);
    reply.code(204);
  });

  /** The language chosen in the web app; the bot uses it too. */
  app.put('/api/me/locale', async (request, reply) => {
    setUserLocale(currentUser(request).id, localeBody.parse(request.body).locale);
    reply.code(204);
  });

  app.get('/api/whoami', async (request) => publicUser(currentUser(request)));
}

/**
 * Ссылка-приглашение: Telegram передаёт код боту как `/start <код>`.
 *
 * Собирается и в списке, и в ответе на создание. Раньше её добавлял только
 * POST, а страница сразу перезапрашивала список — и ссылка пропадала, сколько
 * бы раз ни перезапускали приложение.
 */
function withLink<T extends { code: string }>(invite: T): T & { link: string | null } {
  const bot = getConfig().TG_BOT_USERNAME;
  return { ...invite, link: bot ? `https://t.me/${bot}?start=${invite.code}` : null };
}

function publicUser(user: {
  id: number;
  display_name: string | null;
  is_admin: number;
  telegram_chat_id: string | null;
  locale: string | null;
}) {
  return {
    id: user.id,
    name: user.display_name,
    locale: localeFromTag(user.locale),
    isAdmin: user.is_admin === 1,
    // Есть ли куда слать уведомления — интерфейсу этого достаточно.
    telegramLinked: Boolean(user.telegram_chat_id),
  };
}
