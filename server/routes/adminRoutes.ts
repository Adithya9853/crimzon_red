import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';
import multer from 'multer';
import type { NextFunction, Request, Response } from 'express';
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  clearSessionCookie,
  createAdminSession,
  extractTokenFromRequest,
  getAdminConfigStatus,
  getAuthenticatedAdmin,
  recordFailedLoginAttempt,
  requireAdmin,
  requireCsrfHeader,
  revokeAdminSession,
  setSessionCookie,
  setupInitialAdmin,
  validateAdminCredentials,
} from '../auth.ts';
import {
  ensureStorageDirectories,
  PHOTOS_UPLOAD_DIR,
  readCmsDatabaseSync,
  slugifyCategoryId,
  updateCmsDatabase,
  VIDEOS_UPLOAD_DIR,
} from '../cmsStore.ts';
import type { CmsMediaItem, MediaDiscipline, MediaKind, MediaStatus } from '../cmsStore.ts';

export const adminRouter = Router();

const MAX_PHOTO_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
const MAX_VIDEO_SIZE_BYTES = 150 * 1024 * 1024; // 150 MB

const ALLOWED_PHOTO_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif']);
const ALLOWED_PHOTO_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
]);

const ALLOWED_VIDEO_EXT = new Set(['.mp4', '.webm', '.mov', '.m4v']);
const ALLOWED_VIDEO_MIME = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
]);

function readFileHeaderBytes(filePath: string, length = 32): Buffer {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const bytesRead = fs.readSync(fd, buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
}

function hasValidImageMagicBytes(filePath: string, extLower: string): boolean {
  const head = readFileHeaderBytes(filePath, 16);
  if (head.length < 12) return false;

  if (extLower === '.jpg' || extLower === '.jpeg') {
    return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  }
  if (extLower === '.png') {
    return (
      head[0] === 0x89 &&
      head[1] === 0x50 &&
      head[2] === 0x4e &&
      head[3] === 0x47 &&
      head[4] === 0x0d &&
      head[5] === 0x0a &&
      head[6] === 0x1a &&
      head[7] === 0x0a
    );
  }
  if (extLower === '.webp') {
    return (
      head.subarray(0, 4).toString('ascii') === 'RIFF' &&
      head.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (extLower === '.avif') {
    return head.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  return false;
}

function hasValidVideoMagicBytes(filePath: string, extLower: string): boolean {
  const head = readFileHeaderBytes(filePath, 16);
  if (head.length < 8) return false;

  if (extLower === '.webm') {
    return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  }
  if (extLower === '.mp4' || extLower === '.m4v' || extLower === '.mov') {
    const box = head.subarray(4, 8).toString('ascii');
    return box === 'ftyp' || box === 'moov' || box === 'mdat' || box === 'wide' || box === 'free';
  }
  return false;
}

function safeUnlinkUploadedFile(mediaKind: MediaKind, storedFilename?: string): void {
  if (!storedFilename) return;
  const baseDir = mediaKind === 'image' ? PHOTOS_UPLOAD_DIR : VIDEOS_UPLOAD_DIR;
  const resolved = path.resolve(baseDir, path.basename(storedFilename));
  if (!resolved.startsWith(baseDir + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // Ignore file cleanup errors
  }
}

function createUploadMiddleware(mediaKind: MediaKind) {
  ensureStorageDirectories();
  const destDir = mediaKind === 'image' ? PHOTOS_UPLOAD_DIR : VIDEOS_UPLOAD_DIR;
  const maxFileSize = mediaKind === 'image' ? MAX_PHOTO_SIZE_BYTES : MAX_VIDEO_SIZE_BYTES;
  const allowedExt = mediaKind === 'image' ? ALLOWED_PHOTO_EXT : ALLOWED_VIDEO_EXT;
  const allowedMime = mediaKind === 'image' ? ALLOWED_PHOTO_MIME : ALLOWED_VIDEO_MIME;

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureStorageDirectories();
      cb(null, destDir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeExt = allowedExt.has(ext) ? ext : '';
      const id = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`;
      cb(null, id);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: maxFileSize,
      files: mediaKind === 'image' ? 25 : 1,
    },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const mime = (file.mimetype || '').toLowerCase();
      if (!allowedExt.has(ext) || !allowedMime.has(mime)) {
        cb(
          new Error(
            mediaKind === 'image'
              ? 'Unsupported photograph format. Allowed: JPG, JPEG, PNG, WEBP, AVIF.'
              : 'Unsupported video format. Allowed: MP4, WEBM, MOV, M4V.'
          )
        );
        return;
      }
      cb(null, true);
    },
  });
}

const uploadPhotosMiddleware = createUploadMiddleware('image');
const uploadVideoMiddleware = createUploadMiddleware('video');

function formatFallbackTitle(filename: string): string {
  const stem = filename.replace(/\.[^.]+$/, '');
  const clean = stem.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean || 'Untitled Work';
}

adminRouter.use(express.json({ limit: '1mb' }));
adminRouter.use(requireCsrfHeader);

// Auth Status
adminRouter.get('/status', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const config = getAdminConfigStatus();
  const admin = getAuthenticatedAdmin(req);
  res.json({
    configured: config.configured,
    configSource: config.source,
    authenticated: Boolean(admin),
    userId: admin?.userId ?? null,
  });
});

// One-time Initial Admin Credential Setup (only when unconfigured)
adminRouter.post('/setup', async (req, res) => {
  const limit = checkLoginRateLimit(req);
  if (limit.blocked) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    res.status(429).json({
      error: `Too many attempts. Please try again in ${Math.ceil(limit.retryAfterSec / 60)} minute(s).`,
    });
    return;
  }

  const userId = typeof req.body?.userId === 'string' ? req.body.userId : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  const setupResult = await setupInitialAdmin(userId, password);
  if (!setupResult.ok) {
    if (setupResult.status === 403) {
      recordFailedLoginAttempt(req);
    }
    res.status(setupResult.status).json({ error: setupResult.error });
    return;
  }

  clearLoginRateLimit(req);
  const cleanUser = userId.trim();
  const session = await createAdminSession(cleanUser);
  setSessionCookie(req, res, session.token);

  res.status(201).json({
    authenticated: true,
    userId: cleanUser,
    token: session.token,
  });
});

// Login
adminRouter.post('/login', async (req, res) => {
  const limit = checkLoginRateLimit(req);
  if (limit.blocked) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    res.status(429).json({
      error: `Too many failed login attempts. Try again in ${Math.ceil(limit.retryAfterSec / 60)} minute(s).`,
    });
    return;
  }

  const config = getAdminConfigStatus();
  if (!config.configured) {
    res.status(409).json({
      error: 'Admin account is not configured yet. Complete initial setup first.',
    });
    return;
  }

  const userId = typeof req.body?.userId === 'string' ? req.body.userId : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  const isValid = validateAdminCredentials(userId, password);
  if (!isValid) {
    recordFailedLoginAttempt(req);
    res.status(401).json({ error: 'Invalid Admin User ID or password.' });
    return;
  }

  clearLoginRateLimit(req);
  const cleanUser = userId.trim();
  const session = await createAdminSession(cleanUser);
  setSessionCookie(req, res, session.token);

  res.json({
    authenticated: true,
    userId: cleanUser,
    token: session.token,
  });
});

// Logout
adminRouter.post('/logout', async (req, res) => {
  const rawToken = extractTokenFromRequest(req);
  await revokeAdminSession(rawToken);
  clearSessionCookie(req, res);
  res.json({ authenticated: false });
});

// Protected CMS Routes
adminRouter.use(requireAdmin);

// Dashboard Overview
adminRouter.get('/overview', (_req, res) => {
  const db = readCmsDatabaseSync();
  res.setHeader('Cache-Control', 'no-store');

  const totalPhotographs = db.media.filter((m) => m.mediaType === 'image').length;
  const totalVideos = db.media.filter((m) => m.mediaType === 'video').length;
  const totalPublished = db.media.filter((m) => m.status === 'published').length;
  const totalDrafts = db.media.filter((m) => m.status === 'draft').length;
  const photographyCategoriesCount = db.categories.filter(
    (c) => c.discipline === 'Photography'
  ).length;
  const videoCategoriesCount = db.categories.filter(
    (c) => c.discipline === 'Video Editing'
  ).length;

  const categoryMap = new Map(db.categories.map((c) => [c.id, c]));

  const recentMedia = [...db.media]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 8)
    .map((item) => ({
      ...item,
      categoryName: categoryMap.get(item.categoryId)?.name || item.categoryId,
    }));

  res.json({
    stats: {
      totalPhotographs,
      totalVideos,
      totalPublished,
      totalDrafts,
      photographyCategoriesCount,
      videoCategoriesCount,
      totalCategoriesCount: db.categories.length,
    },
    recentMedia,
  });
});

// List Media with search, filtering, sorting
adminRouter.get('/media', (req, res) => {
  const db = readCmsDatabaseSync();
  res.setHeader('Cache-Control', 'no-store');

  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const type = typeof req.query.type === 'string' ? req.query.type : 'all';
  const category = typeof req.query.category === 'string' ? req.query.category : 'all';
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'newest';

  const categoryMap = new Map(db.categories.map((c) => [c.id, c]));

  let items = db.media.map((item) => ({
    ...item,
    categoryName: categoryMap.get(item.categoryId)?.name || item.categoryId,
    discipline:
      categoryMap.get(item.categoryId)?.discipline ||
      (item.mediaType === 'video' ? 'Video Editing' : 'Photography'),
  }));

  if (type === 'image' || type === 'video') {
    items = items.filter((item) => item.mediaType === type);
  }
  if (category && category !== 'all') {
    items = items.filter((item) => item.categoryId === category);
  }
  if (status === 'published' || status === 'draft') {
    items = items.filter((item) => item.status === status);
  }
  if (search) {
    items = items.filter(
      (item) =>
        item.title.toLowerCase().includes(search) ||
        item.description.toLowerCase().includes(search) ||
        item.categoryName.toLowerCase().includes(search) ||
        item.filename.toLowerCase().includes(search)
    );
  }

  items.sort((a, b) => {
    switch (sort) {
      case 'oldest':
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      case 'title-asc':
        return a.title.localeCompare(b.title);
      case 'title-desc':
        return b.title.localeCompare(a.title);
      case 'newest':
      default:
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
  });

  res.json({ items });
});

// Upload Photographs (single or multiple)
adminRouter.post(
  '/media/photos',
  uploadPhotosMiddleware.array('files', 25),
  async (req, res) => {
    const files = (req.files as Express.Multer.File[] | undefined) || [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Please select at least one photograph to upload.' });
      return;
    }

    const dbSnapshot = readCmsDatabaseSync();
    const photoCategories = new Set(
      dbSnapshot.categories
        .filter((c) => c.discipline === 'Photography')
        .map((c) => c.id)
    );

    let parsedMeta: Array<{
      title?: string;
      description?: string;
      categoryId?: string;
      status?: string;
    }> = [];
    if (typeof req.body?.itemsMeta === 'string' && req.body.itemsMeta.trim()) {
      try {
        const candidate = JSON.parse(req.body.itemsMeta);
        if (Array.isArray(candidate)) {
          parsedMeta = candidate;
        }
      } catch {
        // Fallback to shared fields
      }
    }

    const defaultCategoryId =
      typeof req.body?.categoryId === 'string' ? req.body.categoryId.trim() : 'nature';
    const defaultTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const defaultDescription =
      typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const defaultStatus: MediaStatus =
      req.body?.status === 'draft' ? 'draft' : 'published';

    const createdItems: CmsMediaItem[] = [];
    const errors: string[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const extLower = path.extname(file.originalname).toLowerCase();

      if (!hasValidImageMagicBytes(file.path, extLower)) {
        safeUnlinkUploadedFile('image', file.filename);
        errors.push(`"${file.originalname}" failed image content verification.`);
        continue;
      }

      const meta = parsedMeta[i] || {};
      const itemCategory =
        typeof meta.categoryId === 'string' && meta.categoryId.trim()
          ? meta.categoryId.trim()
          : defaultCategoryId;

      if (!photoCategories.has(itemCategory)) {
        safeUnlinkUploadedFile('image', file.filename);
        errors.push(`Invalid photography category for "${file.originalname}".`);
        continue;
      }

      const rawTitle =
        typeof meta.title === 'string' && meta.title.trim()
          ? meta.title.trim()
          : defaultTitle
            ? files.length > 1
              ? `${defaultTitle} (${i + 1})`
              : defaultTitle
            : formatFallbackTitle(file.originalname);

      const rawDescription =
        typeof meta.description === 'string' ? meta.description.trim() : defaultDescription;

      const itemStatus: MediaStatus =
        meta.status === 'draft'
          ? 'draft'
          : meta.status === 'published'
            ? 'published'
            : defaultStatus;

      const now = new Date().toISOString();
      createdItems.push({
        id: `photo-${crypto.randomUUID()}`,
        title: rawTitle.slice(0, 120),
        description: rawDescription.slice(0, 1000),
        categoryId: itemCategory,
        mediaType: 'image',
        status: itemStatus,
        filename: path.basename(file.originalname),
        storedFilename: file.filename,
        extension: extLower.replace('.', '').toUpperCase(),
        mimeType: file.mimetype,
        fileSize: file.size,
        src: `/uploads/photos/${encodeURIComponent(file.filename)}`,
        isSeeded: false,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (createdItems.length === 0) {
      res.status(400).json({
        error: errors[0] || 'No valid photographs could be processed.',
        details: errors,
      });
      return;
    }

    await updateCmsDatabase((db) => {
      db.media.unshift(...createdItems);
    });

    res.status(201).json({
      uploaded: createdItems,
      warnings: errors,
    });
  }
);

// Upload Video
adminRouter.post(
  '/media/videos',
  uploadVideoMiddleware.single('file'),
  async (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select a video file to upload.' });
      return;
    }

    const extLower = path.extname(file.originalname).toLowerCase();
    if (!hasValidVideoMagicBytes(file.path, extLower)) {
      safeUnlinkUploadedFile('video', file.filename);
      res.status(400).json({ error: 'Uploaded file failed video container verification.' });
      return;
    }

    const dbSnapshot = readCmsDatabaseSync();
    const videoCategories = new Set(
      dbSnapshot.categories
        .filter((c) => c.discipline === 'Video Editing')
        .map((c) => c.id)
    );

    const categoryId =
      typeof req.body?.categoryId === 'string' && req.body.categoryId.trim()
        ? req.body.categoryId.trim()
        : 'instagram-reels';

    if (!videoCategories.has(categoryId)) {
      safeUnlinkUploadedFile('video', file.filename);
      res.status(400).json({ error: 'Selected video editing category does not exist.' });
      return;
    }

    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim()
        : formatFallbackTitle(file.originalname);
    const description =
      typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const status: MediaStatus = req.body?.status === 'draft' ? 'draft' : 'published';

    const now = new Date().toISOString();
    const newItem: CmsMediaItem = {
      id: `video-${crypto.randomUUID()}`,
      title: title.slice(0, 120),
      description: description.slice(0, 1000),
      categoryId,
      mediaType: 'video',
      status,
      filename: path.basename(file.originalname),
      storedFilename: file.filename,
      extension: extLower.replace('.', '').toUpperCase(),
      mimeType: file.mimetype,
      fileSize: file.size,
      src: `/uploads/videos/${encodeURIComponent(file.filename)}`,
      isSeeded: false,
      createdAt: now,
      updatedAt: now,
    };

    await updateCmsDatabase((db) => {
      db.media.unshift(newItem);
    });

    res.status(201).json({ uploaded: newItem });
  }
);

// Update Media Item Metadata / Status / Category
adminRouter.patch('/media/:id', async (req, res) => {
  const targetId = req.params.id;
  const result = await updateCmsDatabase((db) => {
    const idx = db.media.findIndex((m) => m.id === targetId);
    if (idx === -1) {
      return { error: 'Media item not found.', status: 404 as const };
    }

    const item = db.media[idx];
    const nextTitle =
      typeof req.body?.title === 'string' ? req.body.title.trim() : item.title;
    if (!nextTitle) {
      return { error: 'Title cannot be empty.', status: 400 as const };
    }

    const nextDescription =
      typeof req.body?.description === 'string'
        ? req.body.description.trim()
        : item.description;

    const nextCategoryId =
      typeof req.body?.categoryId === 'string' && req.body.categoryId.trim()
        ? req.body.categoryId.trim()
        : item.categoryId;

    const targetCategory = db.categories.find((c) => c.id === nextCategoryId);
    if (!targetCategory) {
      return { error: 'Selected category does not exist.', status: 400 as const };
    }

    const expectedDiscipline: MediaDiscipline =
      item.mediaType === 'video' ? 'Video Editing' : 'Photography';
    if (targetCategory.discipline !== expectedDiscipline) {
      return {
        error: `Please choose a ${expectedDiscipline} category for this item.`,
        status: 400 as const,
      };
    }

    const nextStatus: MediaStatus =
      req.body?.status === 'draft'
        ? 'draft'
        : req.body?.status === 'published'
          ? 'published'
          : item.status;

    const updated: CmsMediaItem = {
      ...item,
      title: nextTitle.slice(0, 120),
      description: nextDescription.slice(0, 1000),
      categoryId: nextCategoryId,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };

    db.media[idx] = updated;
    return { item: updated, status: 200 as const };
  });

  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.json({ item: result.item });
});

// Delete Media Item
adminRouter.delete('/media/:id', async (req, res) => {
  const targetId = req.params.id;
  const result = await updateCmsDatabase((db) => {
    const idx = db.media.findIndex((m) => m.id === targetId);
    if (idx === -1) {
      return { error: 'Media item not found.', status: 404 as const };
    }

    const [removed] = db.media.splice(idx, 1);
    if (removed.isSeeded && removed.seedKey && !db.dismissedSeeds.includes(removed.seedKey)) {
      db.dismissedSeeds.push(removed.seedKey);
    }
    return { removed, status: 200 as const };
  });

  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  if (!result.removed.isSeeded && result.removed.storedFilename) {
    safeUnlinkUploadedFile(result.removed.mediaType, result.removed.storedFilename);
  }

  res.json({ deletedId: targetId });
});

// Category Management
adminRouter.get('/categories', (_req, res) => {
  const db = readCmsDatabaseSync();
  res.setHeader('Cache-Control', 'no-store');

  const counts = new Map<string, { total: number; published: number }>();
  for (const item of db.media) {
    const prev = counts.get(item.categoryId) || { total: 0, published: 0 };
    prev.total += 1;
    if (item.status === 'published') prev.published += 1;
    counts.set(item.categoryId, prev);
  }

  const categories = [...db.categories]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((cat) => ({
      ...cat,
      itemCount: counts.get(cat.id)?.total || 0,
      publishedCount: counts.get(cat.id)?.published || 0,
    }));

  res.json({ categories });
});

adminRouter.post('/categories', async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const discipline =
    req.body?.discipline === 'Video Editing' ? 'Video Editing' : 'Photography';
  const shortLabelInput =
    typeof req.body?.shortLabel === 'string' ? req.body.shortLabel.trim() : '';

  if (name.length < 2 || name.length > 60) {
    res.status(400).json({ error: 'Category name must be between 2 and 60 characters.' });
    return;
  }

  const slug = slugifyCategoryId(name);
  if (!slug || slug === 'all') {
    res.status(400).json({ error: 'Please provide a valid category name.' });
    return;
  }

  const result = await updateCmsDatabase((db) => {
    const duplicate = db.categories.find(
      (c) => c.id === slug || c.name.toLowerCase() === name.toLowerCase()
    );
    if (duplicate) {
      return { error: 'A category with that name already exists.', status: 409 as const };
    }

    const maxOrder = db.categories.reduce((max, c) => Math.max(max, c.sortOrder), 0);
    const created = {
      id: slug,
      name,
      shortLabel: (shortLabelInput || name).slice(0, 32),
      discipline: discipline as MediaDiscipline,
      instagramUrl:
        discipline === 'Video Editing'
          ? 'https://www.instagram.com/itzpreethkmar/'
          : 'https://www.instagram.com/itzpreeth_clicks/',
      isBuiltIn: false,
      sortOrder: maxOrder + 1,
      createdAt: new Date().toISOString(),
    };

    db.categories.push(created);
    return { category: created, status: 201 as const };
  });

  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.status(201).json({ category: result.category });
});

adminRouter.patch('/categories/:id', async (req, res) => {
  const catId = req.params.id;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const shortLabel =
    typeof req.body?.shortLabel === 'string' ? req.body.shortLabel.trim() : '';

  if (name && (name.length < 2 || name.length > 60)) {
    res.status(400).json({ error: 'Category name must be between 2 and 60 characters.' });
    return;
  }

  const result = await updateCmsDatabase((db) => {
    const idx = db.categories.findIndex((c) => c.id === catId);
    if (idx === -1) {
      return { error: 'Category not found.', status: 404 as const };
    }

    const current = db.categories[idx];
    if (name) {
      const conflict = db.categories.find(
        (c) => c.id !== catId && c.name.toLowerCase() === name.toLowerCase()
      );
      if (conflict) {
        return { error: 'Another category already has that name.', status: 409 as const };
      }
    }

    const updated = {
      ...current,
      name: name || current.name,
      shortLabel: (shortLabel || (name ? name : current.shortLabel)).slice(0, 32),
    };
    db.categories[idx] = updated;
    return { category: updated, status: 200 as const };
  });

  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.json({ category: result.category });
});

adminRouter.delete('/categories/:id', async (req, res) => {
  const catId = req.params.id;
  const result = await updateCmsDatabase((db) => {
    const idx = db.categories.findIndex((c) => c.id === catId);
    if (idx === -1) {
      return { error: 'Category not found.', status: 404 as const };
    }

    const cat = db.categories[idx];
    if (cat.isBuiltIn) {
      return {
        error: 'Default portfolio categories cannot be deleted, though you can rename them.',
        status: 400 as const,
      };
    }

    const usedCount = db.media.filter((m) => m.categoryId === catId).length;
    if (usedCount > 0) {
      return {
        error: `Cannot delete "${cat.name}" while ${usedCount} media item(s) are assigned to it. Reassign or remove those items first.`,
        status: 400 as const,
      };
    }

    db.categories.splice(idx, 1);
    return { deletedId: catId, status: 200 as const };
  });

  if ('error' in result) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  res.json({ deletedId: result.deletedId });
});

// Multer & Admin JSON Error Handler
adminRouter.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({
        error: 'File exceeds the maximum allowed upload size (20 MB for photos, 150 MB for videos).',
      });
      return;
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      res.status(400).json({ error: 'Too many files selected in a single upload batch (max 25).' });
      return;
    }
    res.status(400).json({ error: err.message });
    return;
  }

  if (err instanceof Error) {
    res.status(400).json({ error: err.message });
    return;
  }

  res.status(500).json({ error: 'Unexpected admin request error.' });
});
