import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { getDb } from '../server/db.ts';
import { createApiRouter } from '../server/routes.ts';
import { createPhase2Router } from '../server/phase2Routes.ts';
import { createPhase3Router } from '../server/phase3Routes.ts';
import { createPhase4Router } from '../server/phase4Routes.ts';
import { createPhase5Router } from '../server/phase5Routes.ts';
import { createPhase6Router } from '../server/phase6Routes.ts';
import { createPhase7Router } from '../server/phase7Routes.ts';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdk-p7-ui-'));
process.env.DATABASE_PATH = path.join(tmpDir, 'preview.db');
getDb();

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use('/api', createApiRouter());
app.use('/api', createPhase2Router());
app.use('/api', createPhase3Router());
app.use('/api', createPhase4Router());
app.use('/api', createPhase5Router());
app.use('/api', createPhase6Router());
app.use('/api', createPhase7Router());

const distDir = path.resolve(process.cwd(), 'dist');
app.use(express.static(distDir));
app.get('*', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

const server = app.listen(3907, '127.0.0.1', () => {
  console.log('P7_READY');
});

const shutdown = () => {
  server.close(() => {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    process.exit(0);
  });
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
