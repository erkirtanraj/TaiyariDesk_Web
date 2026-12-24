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

async function startServer() {
  // Initialize SQLite database & seed Phase 1 + Phase 2 + Phase 3 + Phase 4 data
  getDb();

  const app = express();
  app.set('trust proxy', 1);

  // Baseline security headers (iframe-compatible)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(
    express.json({
      limit: '18mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );
  ensurePublicUploadsDir();
  app.use('/uploads/images', express.static(PUBLIC_UPLOADS_DIR, { dotfiles: 'deny', index: false }));
  app.use('/api', createApiRouter());
  app.use('/api', createPhase2Router());
  app.use('/api', createPhase3Router());
  app.use('/api', createPhase4Router());
  app.use('/api', createPhase5Router());
  app.use('/api', createPhase6Router());
  app.use('/api', createPhase7Router());

  app.get('/robots.txt', (_req, res) => {
    const base = (process.env.APP_URL || 'https://taiyaridesk.in').replace(/\/+$/, '');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /student\nDisallow: /instructor\nDisallow: /api/\nSitemap: ${base}/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', (_req, res) => {
    res.redirect(302, '/api/public/sitemap.xml');
  });

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html'));

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`TaiyariDesk Phase 1 server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TaiyariDesk server:', err);
  process.exit(1);
});
