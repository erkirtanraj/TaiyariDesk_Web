import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { getDb } from './server/db.ts';
import { createApiRouter } from './server/routes.ts';
import { createPhase2Router } from './server/phase2Routes.ts';
import { createPhase3Router } from './server/phase3Routes.ts';
import { createPhase4Router } from './server/phase4Routes.ts';
import { PUBLIC_UPLOADS_DIR, createPhase5Router, ensurePublicUploadsDir } from './server/phase5Routes.ts';
import { createPhase6Router } from './server/phase6Routes.ts';
import { createPhase7Router } from './server/phase7Routes.ts';

function buildAllowedOrigins(): Set<string> {
  const origins = new Set<string>(['https://taiyaridesk.in', 'https://www.taiyaridesk.in']);
  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl) {
    try {
      origins.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }
  const extra = (process.env.CORS_ORIGINS || '').trim();
  if (extra) {
    for (const part of extra.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      try {
        origins.add(new URL(trimmed).origin);
      } catch {
        // ignore invalid origin entry
      }
    }
  }
  return origins;
}

function shouldUseLargeJsonLimit(urlPath: string): boolean {
  return (
    urlPath.startsWith('/api/uploads/') ||
    urlPath.startsWith('/api/admin/ai/extract-pdf-assets') ||
    urlPath.startsWith('/api/admin/lms/') ||
    urlPath.startsWith('/api/student/assignments/')
  );
}

async function startServer() {
  // Initialize SQLite database & seed Phase 1–7 schemas and indexes
  getDb();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html'));
  const allowedOrigins = buildAllowedOrigins();

  // Security headers (compatible with YouTube embeds, Razorpay checkout, and iframe previews)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.razorpay.com")');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (isProd && (req.secure || req.headers['x-forwarded-proto'] === 'https')) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (isProd) {
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "base-uri 'self'",
          "object-src 'none'",
          "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
          "font-src 'self' data: https://fonts.gstatic.com",
          "img-src 'self' data: blob: https:",
          "media-src 'self' blob: https:",
          "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://api.razorpay.com https://checkout.razorpay.com",
          "connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com",
          "form-action 'self' https://api.razorpay.com",
        ].join('; ')
      );
    }
    next();
  });

  // Strict CORS allowlist for cross-origin API requests (never wildcard *)
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (!origin) return next();
    const requestHost = req.headers.host;
    let isSameHost = false;
    try {
      isSameHost = new URL(origin).host === requestHost;
    } catch {
      isSameHost = false;
    }
    const isDevLocal = !isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
    if (isSameHost || allowedOrigins.has(origin) || isDevLocal) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Razorpay-Signature,X-Razorpay-Event-Id');
      if (req.method === 'OPTIONS') {
        return res.status(204).end();
      }
      return next();
    }
    if (req.method === 'OPTIONS') {
      return res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
    }
    return next();
  });

  // Route-scoped JSON body size limits while preserving rawBody for Razorpay webhook HMAC verification
  const standardJsonParser = express.json({
    limit: '2mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  });
  const uploadJsonParser = express.json({
    limit: '18mb',
    verify: (req, _res, buf) => {
      (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
    },
  });
  app.use((req, res, next) => {
    if (shouldUseLargeJsonLimit(req.path)) {
      return uploadJsonParser(req, res, next);
    }
    return standardJsonParser(req, res, next);
  });

  ensurePublicUploadsDir();
  app.use(
    '/uploads/images',
    express.static(PUBLIC_UPLOADS_DIR, {
      dotfiles: 'deny',
      index: false,
      maxAge: '7d',
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
      },
    })
  );

  app.use('/api', createApiRouter());
  app.use('/api', createPhase2Router());
  app.use('/api', createPhase3Router());
  app.use('/api', createPhase4Router());
  app.use('/api', createPhase5Router());
  app.use('/api', createPhase6Router());
  app.use('/api', createPhase7Router());

  // Unmatched API route returns clean JSON 404 (prevents SPA HTML leaking to API callers)
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.get('/robots.txt', (_req, res) => {
    const base = (process.env.APP_URL || 'https://taiyaridesk.in').replace(/\/+$/, '');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /student\nDisallow: /instructor\nDisallow: /api/\nSitemap: ${base}/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', (_req, res) => {
    res.redirect(302, '/api/public/sitemap.xml');
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '365d',
        immutable: true,
      })
    );
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1h',
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Global error handler: never expose stack traces or internal details to clients
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const parseErr = err as { type?: string; status?: number; statusCode?: number; message?: string };
    if (parseErr?.type === 'entity.too.large' || parseErr?.status === 413) {
      return res.status(413).json({ error: 'Request payload exceeds the allowed size limit.' });
    }
    if (parseErr?.type === 'entity.parse.failed' || (err instanceof SyntaxError && parseErr?.status === 400)) {
      return res.status(400).json({ error: 'Invalid JSON request payload.' });
    }
    console.error('[server-error]', parseErr?.message || err);
    if (res.headersSent) return;
    return res.status(500).json({ error: 'An unexpected server error occurred. Please try again.' });
  });

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`TaiyariDesk server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TaiyariDesk server:', err);
  process.exit(1);
});
