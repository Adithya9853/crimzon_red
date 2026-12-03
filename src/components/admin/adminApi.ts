export type MediaDiscipline = 'Photography' | 'Video Editing';
export type MediaKind = 'image' | 'video';
export type MediaStatus = 'published' | 'draft';

export interface AdminStatusResponse {
  configured: boolean;
  configSource: 'env' | 'db' | 'none';
  authenticated: boolean;
  userId: string | null;
}

export interface AdminAuthResponse {
  authenticated: boolean;
  userId: string;
  token?: string;
}

export interface AdminCategoryItem {
  id: string;
  name: string;
  shortLabel: string;
  discipline: MediaDiscipline;
  instagramUrl: string;
  isBuiltIn: boolean;
  sortOrder: number;
  createdAt: string;
  itemCount: number;
  publishedCount: number;
}

export interface AdminMediaItem {
  id: string;
  title: string;
  description: string;
  categoryId: string;
  categoryName: string;
  discipline: MediaDiscipline;
  mediaType: MediaKind;
  status: MediaStatus;
  filename: string;
  extension: string;
  mimeType: string;
  fileSize: number;
  src: string;
  isSeeded: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminOverviewResponse {
  stats: {
    totalPhotographs: number;
    totalVideos: number;
    totalPublished: number;
    totalDrafts: number;
    photographyCategoriesCount: number;
    videoCategoriesCount: number;
    totalCategoriesCount: number;
  };
  recentMedia: AdminMediaItem[];
}

// Ephemeral in-memory fallback token in case strict third-party iframe cookie policies block HttpOnly cookies
let inMemoryToken: string | null = null;

export function setInMemoryAdminToken(token: string | null): void {
  inMemoryToken = token;
}

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // Ignore JSON parse failure
  }
  return `Request failed (${response.status}).`;
}

async function adminRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, {
    ...options,
    credentials: 'include',
    cache: 'no-store',
    headers,
  });

  if (!response.ok) {
    const message = await parseErrorMessage(response);
    const err = new Error(message) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  return (await response.json()) as T;
}

export const adminApi = {
  getStatus: () => adminRequest<AdminStatusResponse>('/api/admin/status'),

  setupInitialAdmin: async (userId: string, password: string) => {
    const res = await adminRequest<AdminAuthResponse>('/api/admin/setup', {
      method: 'POST',
      body: JSON.stringify({ userId, password }),
    });
    if (res.token) setInMemoryAdminToken(res.token);
    return res;
  },

  login: async (userId: string, password: string) => {
    const res = await adminRequest<AdminAuthResponse>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ userId, password }),
    });
    if (res.token) setInMemoryAdminToken(res.token);
    return res;
  },

  logout: async () => {
    try {
      await adminRequest<{ authenticated: boolean }>('/api/admin/logout', {
        method: 'POST',
      });
    } finally {
      setInMemoryAdminToken(null);
    }
  },

  getOverview: () => adminRequest<AdminOverviewResponse>('/api/admin/overview'),

  getMedia: (params: {
    search?: string;
    type?: string;
    category?: string;
    status?: string;
    sort?: string;
  }) => {
    const query = new URLSearchParams();
    if (params.search) query.set('search', params.search);
    if (params.type && params.type !== 'all') query.set('type', params.type);
    if (params.category && params.category !== 'all') query.set('category', params.category);
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.sort) query.set('sort', params.sort);
    const qs = query.toString();
    return adminRequest<{ items: AdminMediaItem[] }>(
      `/api/admin/media${qs ? `?${qs}` : ''}`
    );
  },

  uploadPhotos: (formData: FormData) =>
    adminRequest<{ uploaded: AdminMediaItem[]; warnings?: string[] }>(
      '/api/admin/media/photos',
      {
        method: 'POST',
        body: formData,
      }
    ),

  uploadVideo: (formData: FormData) =>
    adminRequest<{ uploaded: AdminMediaItem }>('/api/admin/media/videos', {
      method: 'POST',
      body: formData,
    }),

  updateMedia: (
    id: string,
    payload: {
      title?: string;
      description?: string;
      categoryId?: string;
      status?: MediaStatus;
    }
  ) =>
    adminRequest<{ item: AdminMediaItem }>(`/api/admin/media/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteMedia: (id: string) =>
    adminRequest<{ deletedId: string }>(`/api/admin/media/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  getCategories: () =>
    adminRequest<{ categories: AdminCategoryItem[] }>('/api/admin/categories'),

  createCategory: (payload: {
    name: string;
    shortLabel?: string;
    discipline: MediaDiscipline;
  }) =>
    adminRequest<{ category: AdminCategoryItem }>('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCategory: (
    id: string,
    payload: { name?: string; shortLabel?: string }
  ) =>
    adminRequest<{ category: AdminCategoryItem }>(
      `/api/admin/categories/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    ),

  deleteCategory: (id: string) =>
    adminRequest<{ deletedId: string }>(
      `/api/admin/categories/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      }
    ),
};
