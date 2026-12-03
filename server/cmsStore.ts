import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type MediaDiscipline = 'Photography' | 'Video Editing';
export type MediaKind = 'image' | 'video';
export type MediaStatus = 'published' | 'draft';

export interface CmsCategory {
  id: string;
  name: string;
  shortLabel: string;
  discipline: MediaDiscipline;
  instagramUrl: string;
  isBuiltIn: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface CmsMediaItem {
  id: string;
  seedKey?: string;
  title: string;
  description: string;
  categoryId: string;
  mediaType: MediaKind;
  status: MediaStatus;
  filename: string;
  storedFilename?: string;
  extension: string;
  mimeType: string;
  fileSize: number;
  src: string;
  isSeeded: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoredAdminCredentials {
  userId: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface CmsDatabase {
  version: number;
  adminCredentials: StoredAdminCredentials | null;
  categories: CmsCategory[];
  media: CmsMediaItem[];
  dismissedSeeds: string[];
}

export interface SessionRecord {
  tokenId: string;
  userId: string;
  expiresAt: number;
  createdAt: number;
  revoked?: boolean;
}

const IS_VERCEL = Boolean(process.env.VERCEL);

export const STORAGE_ROOT = IS_VERCEL
  ? path.join('/tmp', 'preetham-cms-storage')
  : path.resolve(process.cwd(), 'storage');
export const CMS_DB_PATH = path.join(STORAGE_ROOT, 'cms-data.json');
export const SESSIONS_DB_PATH = path.join(STORAGE_ROOT, 'sessions.json');
export const SESSION_KEY_PATH = path.join(STORAGE_ROOT, '.session-key');
export const UPLOADS_ROOT = path.join(STORAGE_ROOT, 'uploads');
export const PHOTOS_UPLOAD_DIR = path.join(UPLOADS_ROOT, 'photos');
export const VIDEOS_UPLOAD_DIR = path.join(UPLOADS_ROOT, 'videos');

const PUBLIC_PREETHAM_ROOT = path.resolve(process.cwd(), 'public', 'preetham');

const SEED_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif']);
const SEED_VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov']);

const SEED_FOLDERS: ReadonlyArray<{
  categoryId: string;
  mediaType: MediaKind;
  parts: readonly string[];
}> = [
  { categoryId: 'nature', mediaType: 'image', parts: ['PHOTOGRAPHY', 'nature'] },
  { categoryId: 'wildlife', mediaType: 'image', parts: ['PHOTOGRAPHY', 'wildlife'] },
  { categoryId: 'birds', mediaType: 'image', parts: ['PHOTOGRAPHY', 'birds'] },
  { categoryId: 'portraits', mediaType: 'image', parts: ['PHOTOGRAPHY', 'potraits'] },
  { categoryId: 'travel', mediaType: 'image', parts: ['PHOTOGRAPHY', 'travel'] },
  { categoryId: 'landscapes', mediaType: 'image', parts: ['PHOTOGRAPHY', 'landscape'] },
  { categoryId: 'instagram-reels', mediaType: 'video', parts: ['VIDEOGRAPHY', 'instagram-reels'] },
];

const DEFAULT_CATEGORIES: ReadonlyArray<Omit<CmsCategory, 'createdAt'>> = [
  {
    id: 'nature',
    name: 'Nature Photography',
    shortLabel: 'Nature',
    discipline: 'Photography',
    instagramUrl: 'https://www.instagram.com/itzpreeth_clicks/',
    isBuiltIn: true,
    sortOrder: 1,
  },
  {
    id: 'wildlife',
    name: 'Wildlife Photography',
    shortLabel: 'Wildlife',
    discipline: 'Photography',
    instagramUrl: 'https://www.instagram.com/itzpreeth_clicks/',
    isBuiltIn: true,
    sortOrder: 2,
  },
  {
    id: 'birds',
    name: 'Bird Photography',
    shortLabel: 'Birds',
    discipline: 'Photography',
    instagramUrl: 'https://www.instagram.com/itzpreeth_clicks/',
    isBuiltIn: true,
    sortOrder: 3,
  },
  {
    id: 'portraits',
    name: 'Portrait Photography',
    shortLabel: 'Portraits',
    discipline: 'Photography',
    instagramUrl: 'https://www.instagram.com/itzpreeth_clicks/',
    isBuiltIn: true,
    sortOrder: 4,
  },
  {
    id: 'travel',
    name: 'Travel Photography',
    shortLabel: 'Travel',
    discipline: 'Photography',
    instagramUrl: 'https://www.instagram.com/itzpreeth_clicks/',
    isBuiltIn: true,
    sortOrder: 5,
  },
  {
    id: 'landscapes',
    name: 'Landscape Photography',
    shortLabel: 'Landscapes',
    discipline: 'Photography',
    instagramUrl: 'https://www.instagram.com/itzpreeth_clicks/',
    isBuiltIn: true,
    sortOrder: 6,
  },
  {
    id: 'instagram-reels',
    name: 'Cinematic Instagram Reels',
    shortLabel: 'Cinematic Reels',
    discipline: 'Video Editing',
    instagramUrl: 'https://www.instagram.com/itzpreethkmar/',
    isBuiltIn: true,
    sortOrder: 7,
  },
  {
    id: 'travel-videos',
    name: 'Travel Videos',
    shortLabel: 'Travel Videos',
    discipline: 'Video Editing',
    instagramUrl: 'https://www.instagram.com/itzpreethkmar/',
    isBuiltIn: true,
    sortOrder: 8,
  },
  {
    id: 'event-highlights',
    name: 'Event Highlights',
    shortLabel: 'Event Highlights',
    discipline: 'Video Editing',
    instagramUrl: 'https://www.instagram.com/itzpreethkmar/',
    isBuiltIn: true,
    sortOrder: 9,
  },
  {
    id: 'short-form-videos',
    name: 'Short-form Social Media Videos',
    shortLabel: 'Short-Form Videos',
    discipline: 'Video Editing',
    instagramUrl: 'https://www.instagram.com/itzpreethkmar/',
    isBuiltIn: true,
    sortOrder: 10,
  },
  {
    id: 'cinematic-montages',
    name: 'Cinematic Montages',
    shortLabel: 'Cinematic Montages',
    discipline: 'Video Editing',
    instagramUrl: 'https://www.instagram.com/itzpreethkmar/',
    isBuiltIn: true,
    sortOrder: 11,
  },
  {
    id: 'visual-storytelling-videos',
    name: 'Creative Visual Storytelling Videos',
    shortLabel: 'Visual Storytelling',
    discipline: 'Video Editing',
    instagramUrl: 'https://www.instagram.com/itzpreethkmar/',
    isBuiltIn: true,
    sortOrder: 12,
  },
];

let cmsQueue: Promise<unknown> = Promise.resolve();
let sessionQueue: Promise<unknown> = Promise.resolve();

export function ensureStorageDirectories(): void {
  fs.mkdirSync(STORAGE_ROOT, { recursive: true, mode: 0o755 });
  fs.mkdirSync(PHOTOS_UPLOAD_DIR, { recursive: true, mode: 0o755 });
  fs.mkdirSync(VIDEOS_UPLOAD_DIR, { recursive: true, mode: 0o755 });
}

function writeFileAtomic(targetPath: string, content: string, mode = 0o600): void {
  ensureStorageDirectories();
  const tempPath = `${targetPath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tempPath, content, { encoding: 'utf8', mode });
  fs.renameSync(tempPath, targetPath);
}

function guessMimeFromExt(extLower: string): string {
  switch (extLower) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.avif':
      return 'image/avif';
    case '.mp4':
    case '.m4v':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    case '.mov':
      return 'video/quicktime';
    default:
      return 'application/octet-stream';
  }
}

function seedMediaFromPublic(db: CmsDatabase): boolean {
  if (!fs.existsSync(PUBLIC_PREETHAM_ROOT)) {
    return false;
  }

  const existingSeedKeys = new Set(
    db.media.map((item) => item.seedKey).filter((k): k is string => Boolean(k))
  );
  const dismissedSet = new Set(db.dismissedSeeds);
  const categoryMap = new Map(db.categories.map((c) => [c.id, c]));

  let changed = false;
  let scannedTotalIdx = 0;
  let scannedVideoIdx = 0;

  for (const folder of SEED_FOLDERS) {
    const dirPath = path.join(PUBLIC_PREETHAM_ROOT, ...folder.parts);
    if (!fs.existsSync(dirPath)) {
      continue;
    }

    const allowed = folder.mediaType === 'image' ? SEED_IMAGE_EXTENSIONS : SEED_VIDEO_EXTENSIONS;
    const entries = fs
      .readdirSync(dirPath, { withFileTypes: true })
      .filter((entry) => {
        if (
          !entry.isFile() ||
          entry.name.startsWith('.') ||
          entry.name === 'WhatsApp Video 2026-11-19 at 1.04.32 PM.mp4'
        ) {
          return false;
        }
        return allowed.has(path.extname(entry.name).toLowerCase());
      })
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

    for (const filename of entries) {
      scannedTotalIdx += 1;
      if (folder.mediaType === 'video') {
        scannedVideoIdx += 1;
      }

      const seedKey = `${folder.categoryId}/${filename}`;
      if (existingSeedKeys.has(seedKey) || dismissedSet.has(seedKey)) {
        continue;
      }

      const fullPath = path.join(dirPath, filename);
      const stat = fs.statSync(fullPath);
      const extLower = path.extname(filename).toLowerCase();
      const cat = categoryMap.get(folder.categoryId);
      const shortLabel = cat?.shortLabel || folder.categoryId;

      const cleanTitle =
        folder.mediaType === 'image'
          ? `${shortLabel} Frame ${String(scannedTotalIdx).padStart(2, '0')}`
          : `Cinematic Reel ${String(scannedVideoIdx).padStart(2, '0')}`;

      const src = `/${['preetham', ...folder.parts, filename]
        .map((segment) => encodeURIComponent(segment))
        .join('/')}`;

      const timestamp = stat.mtime.toISOString();

      db.media.push({
        id: `${folder.categoryId}-${filename}`,
        seedKey,
        title: cleanTitle,
        description: '',
        categoryId: folder.categoryId,
        mediaType: folder.mediaType,
        status: 'published',
        filename,
        extension: extLower.replace('.', '').toUpperCase(),
        mimeType: guessMimeFromExt(extLower),
        fileSize: stat.size,
        src,
        isSeeded: true,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      existingSeedKeys.add(seedKey);
      changed = true;
    }
  }

  return changed;
}

function normalizeAndMigrateDb(raw: Partial<CmsDatabase> | null): { db: CmsDatabase; dirty: boolean } {
  const now = new Date().toISOString();
  let dirty = false;

  const db: CmsDatabase = {
    version: typeof raw?.version === 'number' ? raw.version : 1,
    adminCredentials: raw?.adminCredentials ?? null,
    categories: Array.isArray(raw?.categories) ? [...raw.categories] : [],
    media: Array.isArray(raw?.media) ? [...raw.media] : [],
    dismissedSeeds: Array.isArray(raw?.dismissedSeeds) ? [...raw.dismissedSeeds] : [],
  };

  if (!raw) {
    dirty = true;
  }

  const existingCategoryIds = new Set(db.categories.map((c) => c.id));
  for (const defCat of DEFAULT_CATEGORIES) {
    if (!existingCategoryIds.has(defCat.id)) {
      db.categories.push({
        ...defCat,
        createdAt: now,
      });
      dirty = true;
    }
  }

  db.categories.sort((a, b) => a.sortOrder - b.sortOrder);

  if (seedMediaFromPublic(db)) {
    dirty = true;
  }

  return { db, dirty };
}

export function readCmsDatabaseSync(): CmsDatabase {
  ensureStorageDirectories();
  let raw: Partial<CmsDatabase> | null = null;
  if (fs.existsSync(CMS_DB_PATH)) {
    try {
      const content = fs.readFileSync(CMS_DB_PATH, 'utf8');
      raw = JSON.parse(content) as Partial<CmsDatabase>;
    } catch (error) {
      console.error('Failed to parse cms-data.json, creating backup and reinitializing:', error);
      const backupPath = `${CMS_DB_PATH}.corrupt-${Date.now()}.bak`;
      try {
        fs.renameSync(CMS_DB_PATH, backupPath);
      } catch {
        // Ignore backup rename failure
      }
      raw = null;
    }
  }

  const { db, dirty } = normalizeAndMigrateDb(raw);
  if (dirty) {
    writeFileAtomic(CMS_DB_PATH, JSON.stringify(db, null, 2), 0o600);
  }
  return db;
}

export function updateCmsDatabase<T>(mutator: (db: CmsDatabase) => T | Promise<T>): Promise<T> {
  const run = async (): Promise<T> => {
    const db = readCmsDatabaseSync();
    const result = await mutator(db);
    writeFileAtomic(CMS_DB_PATH, JSON.stringify(db, null, 2), 0o600);
    return result;
  };

  const next = cmsQueue.then(run, run);
  cmsQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function readSessionsSync(): SessionRecord[] {
  ensureStorageDirectories();
  if (!fs.existsSync(SESSIONS_DB_PATH)) {
    return [];
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(SESSIONS_DB_PATH, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.filter(
      (item): item is SessionRecord =>
        Boolean(item) &&
        typeof item.tokenId === 'string' &&
        typeof item.userId === 'string' &&
        typeof item.expiresAt === 'number' &&
        item.expiresAt > now
    );
  } catch {
    return [];
  }
}

export function updateSessions(mutator: (sessions: SessionRecord[]) => SessionRecord[]): Promise<void> {
  const run = async (): Promise<void> => {
    const now = Date.now();
    const active = readSessionsSync().filter((s) => s.expiresAt > now);
    const updated = mutator(active).filter((s) => s.expiresAt > now);
    writeFileAtomic(SESSIONS_DB_PATH, JSON.stringify(updated, null, 2), 0o600);
  };

  const next = sessionQueue.then(run, run);
  sessionQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function slugifyCategoryId(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function buildPublicPortfolioPayload(db: CmsDatabase) {
  const publishedMedia = db.media
    .filter((item) => item.status === 'published')
    .sort((a, b) => {
      if (a.isSeeded !== b.isSeeded) {
        return a.isSeeded ? 1 : -1;
      }
      if (!a.isSeeded && !b.isSeeded) {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      return 0;
    });

  const countByCategory = new Map<string, number>();
  for (const item of publishedMedia) {
    countByCategory.set(item.categoryId, (countByCategory.get(item.categoryId) || 0) + 1);
  }

  const categoryById = new Map(db.categories.map((c) => [c.id, c]));

  const corePhotographyIds = new Set([
    'nature',
    'wildlife',
    'birds',
    'portraits',
    'travel',
    'landscapes',
    'instagram-reels',
  ]);

  const visibleCategories = db.categories
    .filter(
      (cat) =>
        corePhotographyIds.has(cat.id) || (countByCategory.get(cat.id) || 0) > 0
    )
    .map((cat) => ({
      id: cat.id,
      label: cat.shortLabel || cat.name,
      fullName: cat.name,
      discipline: cat.discipline,
      count: countByCategory.get(cat.id) || 0,
    }));

  const items = publishedMedia.map((media, idx) => {
    const cat = categoryById.get(media.categoryId);
    const discipline: MediaDiscipline =
      cat?.discipline || (media.mediaType === 'video' ? 'Video Editing' : 'Photography');
    const instagramUrl =
      cat?.instagramUrl ||
      (discipline === 'Video Editing'
        ? 'https://www.instagram.com/itzpreethkmar/'
        : 'https://www.instagram.com/itzpreeth_clicks/');

    return {
      id: media.id,
      index: String(idx + 1).padStart(2, '0'),
      title: media.title,
      description: media.description || undefined,
      filename: media.filename,
      extension: media.extension,
      categoryId: media.categoryId,
      category: cat?.name || media.categoryId,
      discipline,
      mediaType: media.mediaType,
      src: media.src,
      instagramUrl,
      createdAt: media.createdAt,
    };
  });

  const photographyGenreCount = db.categories.filter(
    (cat) => cat.discipline === 'Photography'
  ).length;

  return {
    folderExists: fs.existsSync(PUBLIC_PREETHAM_ROOT) || publishedMedia.length > 0,
    categories: [
      {
        id: 'all',
        label: 'All Work',
        fullName: 'All Work',
        discipline: 'Photography' as MediaDiscipline,
        count: items.length,
      },
      ...visibleCategories,
    ],
    items,
    stats: {
      totalPublished: items.length,
      photographyGenreCount: Math.max(photographyGenreCount, 6),
    },
  };
}
