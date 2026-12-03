import { Router } from 'express';
import { buildPublicPortfolioPayload, readCmsDatabaseSync } from '../cmsStore.ts';

export const portfolioRouter = Router();

portfolioRouter.get('/media', (_req, res) => {
  const db = readCmsDatabaseSync();
  res.setHeader('Cache-Control', 'no-store');
  res.json(buildPublicPortfolioPayload(db));
});
