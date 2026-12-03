import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import contactHandler from './api/contact.ts';
import {
  ensureStorageDirectories,
  PHOTOS_UPLOAD_DIR,
  readCmsDatabaseSync,
  VIDEOS_UPLOAD_DIR,
} from './server/cmsStore.ts';
import { adminRouter } from './server/routes/adminRoutes.ts';
import { portfolioRouter } from './server/routes/portfolioRoutes.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

async function startServer() {
  ensureStorageDirectories();
  readCmsDatabaseSync();

  const app = express();
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    if (req.path.includes('..') || req.path.includes('\0')) {
      res.status(400).json({ error: 'Invalid path.' });
      return;
    }
    next();
  });

  app.use(
    '/uploads/photos',
    (_req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      next();
    },
    express.static(PHOTOS_UPLOAD_DIR, {
      dotfiles: 'deny',
      fallthrough: false,
      maxAge: '7d',
    })
  );

  app.use(
    '/uploads/videos',
    (_req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      next();
    },
    express.static(VIDEOS_UPLOAD_DIR, {
      dotfiles: 'deny',
      fallthrough: false,
      maxAge: '7d',
    })
  );

  app.use('/api/portfolio', portfolioRouter);
  app.use('/api/admin', adminRouter);

  app.all('/api/contact', express.json(), async (req, res) => {
    try {
      await contactHandler(req, res);
    } catch (error) {
      console.error('Unhandled error in /api/contact:', error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Internal server error.' });
      }
    }
  });

  app.use(
    '/uploads',
    (_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (!res.headersSent) {
        res.status(404).json({ error: 'Uploaded file not found.' });
      }
    }
  );

  const distDir = path.resolve(__dirname, 'dist');
  const distIndex = path.join(distDir, 'index.html');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && fs.existsSync(distIndex));

  if (isProd && fs.existsSync(distIndex)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(distIndex);
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
