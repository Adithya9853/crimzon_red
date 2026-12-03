import express from 'express';
import {
  ensureStorageDirectories,
  PHOTOS_UPLOAD_DIR,
  readCmsDatabaseSync,
  VIDEOS_UPLOAD_DIR,
} from '../server/cmsStore.ts';
import { adminRouter } from '../server/routes/adminRoutes.ts';
import { portfolioRouter } from '../server/routes/portfolioRoutes.ts';

const app = express();
app.set('trust proxy', 1);

// Restore original path when Vercel rewrites /api/admin/*, /api/portfolio/*, or /uploads/* to /api/server
app.use((req, res, next) => {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const rewrittenRoute = urlObj.searchParams.get('__route');
  if (rewrittenRoute) {
    if (
      rewrittenRoute.includes('..') ||
      rewrittenRoute.includes('\0') ||
      !(
        rewrittenRoute === '/api/portfolio' ||
        rewrittenRoute.startsWith('/api/portfolio/') ||
        rewrittenRoute === '/api/admin' ||
        rewrittenRoute.startsWith('/api/admin/') ||
        rewrittenRoute.startsWith('/uploads/')
      )
    ) {
      res.status(400).json({ error: 'Invalid path.' });
      return;
    }
    urlObj.searchParams.delete('__route');
    const qs = urlObj.searchParams.toString();
    req.url = qs ? `${rewrittenRoute}?${qs}` : rewrittenRoute;
  } else if (req.path.includes('..') || req.path.includes('\0')) {
    res.status(400).json({ error: 'Invalid path.' });
    return;
  }
  next();
});

app.use((_req, _res, next) => {
  ensureStorageDirectories();
  readCmsDatabaseSync();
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

app.use(
  '/uploads',
  (_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (!res.headersSent) {
      res.status(404).json({ error: 'Uploaded file not found.' });
    }
  }
);

export default app;
