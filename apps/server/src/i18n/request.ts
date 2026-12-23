/** Which language a request is answered in. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { localeFromHeader, parseLocale, type Locale } from './locale.js';
import { renderError } from './errors.js';
import { EXPORT_PREFIX } from '../routes/export.js';

declare module 'fastify' {
  interface FastifyRequest {
    locale: Locale;
  }
}

/** Fields of API responses that hold a stored error. */
const STORED_ERROR_FIELDS = new Set(['last_error', 'backfill_error']);

/** The web app names the language on screen in this header. */
const chosen = (request: FastifyRequest): Locale | null => {
  const header = request.headers['x-locale'];
  return typeof header === 'string' ? parseLocale(header) : null;
};

/** The export API is read by programs, so it answers in English whatever is asked. */
const fixed = (request: FastifyRequest): Locale | null =>
  request.url.startsWith(EXPORT_PREFIX) ? 'en' : null;

/**
 * Sets `request.locale` (the `X-Locale` header, then the account, then the
 * browser's `Accept-Language`) and renders stored errors in that language.
 *
 * Call it after the auth hook is registered: it reads `request.user`.
 */
export function registerRequestLocale(app: FastifyInstance): void {
  app.addHook('onRequest', async (request) => {
    request.locale =
      fixed(request) ?? chosen(request) ?? localeFromHeader(request.headers['accept-language']);
  });
  app.addHook('preHandler', async (request) => {
    request.locale =
      fixed(request) ?? chosen(request) ?? parseLocale(request.user?.locale) ?? request.locale;
  });
  app.addHook('preSerialization', async (request, _reply, payload) =>
    localizeErrors(payload, request.locale),
  );
}

function localizeErrors(value: unknown, locale: Locale): unknown {
  if (Array.isArray(value)) return value.map((item) => localizeErrors(item, locale));
  if (value === null || typeof value !== 'object') return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      STORED_ERROR_FIELDS.has(key) && typeof item === 'string'
        ? renderError(item, locale)
        : localizeErrors(item, locale),
    ]),
  );
}
