import type { FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import { isHttps } from './config.js';

/**
 * Security headers on every response, the built web app and the SSE stream included.
 *
 * The policy allows only what the built app loads: its own scripts, styles,
 * images, fonts and API. Fonts and images also allow `data:`, because Vite
 * inlines small assets. There are no inline scripts or style attributes; keep it
 * that way, or widen the matching directive here.
 *
 * Helmet's default directives are off: among them `upgrade-insecure-requests`
 * would break an install reached over plain HTTP on a local network.
 */
export async function registerSecurityHeaders(app: FastifyInstance): Promise<void> {
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    referrerPolicy: { policy: 'no-referrer' },
    xFrameOptions: { action: 'deny' },
    // Only meaningful over https. Subdomains are left alone: a self-hosted app
    // must not decide that for the rest of someone's domain.
    strictTransportSecurity: isHttps()
      ? { maxAge: 365 * 24 * 3600, includeSubDomains: false }
      : false,
  });
}
