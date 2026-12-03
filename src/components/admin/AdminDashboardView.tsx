import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Edit3,
  ExternalLink,
  Film,
  FolderPlus,
  ImagePlus,
  Images,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Video,
  X,
  AlertCircle,
} from 'lucide-react';
import {
  adminApi,
  type AdminCategoryItem,
  type AdminMediaItem,
  type AdminOverviewResponse,
  type MediaDiscipline,
  type MediaStatus,
} from './adminApi';

type DashboardTab = 'overview' | 'media' | 'upload-photos' | 'upload-videos' | 'categories';

interface QueuedPhoto {
  localId: string;
  file: File;
  previewUrl: string;
  title: string;
  description: string;
  categoryId: string;
  status: MediaStatus;
}

interface AdminDashboardViewProps {
  userId: string;
  onLoggedOut: () => void;
  onNavigatePublic: () => void;
}

const MAX_PHOTO_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = 150 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function fileStemToTitle(filename: string): string {
  const stem = filename.replace(/\.[^.]+$/, '');
  const clean = stem.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean || 'Untitled Work';
}

export function AdminDashboardView({
  userId,
  onLoggedOut,
  onNavigatePublic,
}: AdminDashboardViewProps) {
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [categories, setCategories] = useState<AdminCategoryItem[]>([]);
  const [mediaItems, setMediaItems] = useState<AdminMediaItem[]>([]);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const [notice, setNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Media filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'image' | 'video'>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'published' | 'draft'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title-asc' | 'title-desc'>('newest');

  // Photo upload state
  const [photoQueue, setPhotoQueue] = useState<QueuedPhoto[]>([]);
  const [defaultPhotoCategory, setDefaultPhotoCategory] = useState('nature');
  const [defaultPhotoStatus, setDefaultPhotoStatus] = useState<MediaStatus>('published');
  const [photoDragOver, setPhotoDragOver] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Video upload state
  const [queuedVideoFile, setQueuedVideoFile] = useState<File | null>(null);
  const [queuedVideoPreviewUrl, setQueuedVideoPreviewUrl] = useState<string | null>(null);
  const [videoTitle, setVideoTitle] = useState('');
  const [videoDescription, setVideoDescription] = useState('');
  const [videoCategoryId, setVideoCategoryId] = useState('instagram-reels');
  const [videoStatus, setVideoStatus] = useState<MediaStatus>('published');
  const [videoDragOver, setVideoDragOver] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  // Edit Media modal
  const [editingItem, setEditingItem] = useState<AdminMediaItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editCategoryId, setEditCategoryId] = useState('');
  const [editStatus, setEditStatus] = useState<MediaStatus>('published');
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete Media confirmation modal
  const [deletingItem, setDeletingItem] = useState<AdminMediaItem | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Category Management state
  const [newCatName, setNewCatName] = useState('');
  const [newCatShort, setNewCatShort] = useState('');
  const [newCatDiscipline, setNewCatDiscipline] = useState<MediaDiscipline>('Photography');
  const [creatingCat, setCreatingCat] = useState(false);
  const [editingCat, setEditingCat] = useState<AdminCategoryItem | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatShort, setEditCatShort] = useState('');
  const [savingCat, setSavingCat] = useState(false);
  const [deletingCat, setDeletingCat] = useState<AdminCategoryItem | null>(null);
  const [deletingCatBusy, setDeletingCatBusy] = useState(false);

  const photoCategories = useMemo(
    () => categories.filter((c) => c.discipline === 'Photography'),
    [categories]
  );

  const videoCategories = useMemo(
    () => categories.filter((c) => c.discipline === 'Video Editing'),
    [categories]
  );

  const handleAuthError = useCallback(
    (err: unknown) => {
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        onLoggedOut();
        return true;
      }
      return false;
    },
    [onLoggedOut]
  );

  const loadCoreData = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const [overviewRes, catRes] = await Promise.all([
        adminApi.getOverview(),
        adminApi.getCategories(),
      ]);
      setOverview(overviewRes);
      setCategories(catRes.categories);
    } catch (err) {
      if (!handleAuthError(err)) {
        setNotice({
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to load dashboard data.',
        });
      }
    } finally {
      setLoadingOverview(false);
    }
  }, [handleAuthError]);

  const loadMediaLibrary = useCallback(async () => {
    setLoadingMedia(true);
    try {
      const res = await adminApi.getMedia({
        search: searchQuery,
        type: filterType,
        category: filterCategory,
        status: filterStatus,
        sort: sortBy,
      });
      setMediaItems(res.items);
    } catch (err) {
      if (!handleAuthError(err)) {
        setNotice({
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to load media library.',
        });
      }
    } finally {
      setLoadingMedia(false);
    }
  }, [filterCategory, filterStatus, filterType, handleAuthError, searchQuery, sortBy]);

  useEffect(() => {
    void loadCoreData();
  }, [loadCoreData]);

  useEffect(() => {
    void loadMediaLibrary();
  }, [loadMediaLibrary]);

  // Revoke object URLs on unmount
  const photoQueueRef = useRef<QueuedPhoto[]>([]);
  photoQueueRef.current = photoQueue;
  const videoPreviewRef = useRef<string | null>(null);
  videoPreviewRef.current = queuedVideoPreviewUrl;

  useEffect(() => {
    return () => {
      for (const q of photoQueueRef.current) {
        URL.revokeObjectURL(q.previewUrl);
      }
      if (videoPreviewRef.current) {
        URL.revokeObjectURL(videoPreviewRef.current);
      }
    };
  }, []);

  const refreshAll = async () => {
    await Promise.all([loadCoreData(), loadMediaLibrary()]);
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await adminApi.logout();
    } finally {
      setLoggingOut(false);
      onLoggedOut();
    }
  };

  // Photo Queue Handlers
  const appendPhotosToQueue = (files: FileList | File[]) => {
    const incoming = Array.from(files);
    const validExt = /\.(jpe?g|png|webp|avif)$/i;
    const rejected: string[] = [];
    const additions: QueuedPhoto[] = [];

    for (const file of incoming) {
      if (!validExt.test(file.name) && !file.type.startsWith('image/')) {
        rejected.push(`"${file.name}" is not a supported image format.`);
        continue;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        rejected.push(`"${file.name}" exceeds the 20 MB limit.`);
        continue;
      }

      additions.push({
        localId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        title: fileStemToTitle(file.name),
        description: '',
        categoryId: defaultPhotoCategory || photoCategories[0]?.id || 'nature',
        status: defaultPhotoStatus,
      });
    }

    if (rejected.length > 0) {
      setNotice({ type: 'error', message: rejected[0] });
    }
    if (additions.length > 0) {
      setPhotoQueue((prev) => [...prev, ...additions]);
    }
  };

  const removeQueuedPhoto = (localId: string) => {
    setPhotoQueue((prev) => {
      const target = prev.find((p) => p.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.localId !== localId);
    });
  };

  const clearPhotoQueue = () => {
    setPhotoQueue((prev) => {
      for (const p of prev) URL.revokeObjectURL(p.previewUrl);
      return [];
    });
  };

  const handleUploadPhotos = async (e: FormEvent) => {
    e.preventDefault();
    if (photoQueue.length === 0) {
      setNotice({ type: 'error', message: 'Select at least one photograph first.' });
      return;
    }

    setUploadingPhotos(true);
    setNotice(null);
    try {
      const formData = new FormData();
      const meta = photoQueue.map((q) => ({
        title: q.title.trim() || fileStemToTitle(q.file.name),
        description: q.description.trim(),
        categoryId: q.categoryId,
        status: q.status,
      }));
      formData.append('itemsMeta', JSON.stringify(meta));
      formData.append('categoryId', defaultPhotoCategory);
      formData.append('status', defaultPhotoStatus);
      for (const q of photoQueue) {
        formData.append('files', q.file);
      }

      const result = await adminApi.uploadPhotos(formData);
      clearPhotoQueue();
      await refreshAll();

      const count = result.uploaded.length;
      const warnMsg =
        result.warnings && result.warnings.length > 0
          ? ` (${result.warnings[0]})`
          : '';
      setNotice({
        type: 'success',
        message: `Uploaded ${count} photograph${count === 1 ? '' : 's'} successfully.${warnMsg}`,
      });
    } catch (err) {
      if (!handleAuthError(err)) {
        setNotice({
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to upload photographs.',
        });
      }
    } finally {
      setUploadingPhotos(false);
    }
  };

  // Video Upload Handlers
  const selectVideoFile = (file: File | undefined) => {
    if (!file) return;
    const validExt = /\.(mp4|webm|mov|m4v)$/i;
    if (!validExt.test(file.name) && !file.type.startsWith('video/')) {
      setNotice({
        type: 'error',
        message: 'Unsupported video format. Allowed: MP4, WEBM, MOV, M4V.',
      });
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setNotice({
        type: 'error',
        message: `"${file.name}" (${formatBytes(file.size)}) exceeds the 150 MB video limit.`,
      });
      return;
    }

    if (queuedVideoPreviewUrl) {
      URL.revokeObjectURL(queuedVideoPreviewUrl);
    }
    setQueuedVideoFile(file);
    setQueuedVideoPreviewUrl(URL.createObjectURL(file));
    if (!videoTitle.trim()) {
      setVideoTitle(fileStemToTitle(file.name));
    }
    setNotice(null);
  };

  const clearQueuedVideo = () => {
    if (queuedVideoPreviewUrl) {
      URL.revokeObjectURL(queuedVideoPreviewUrl);
    }
    setQueuedVideoFile(null);
    setQueuedVideoPreviewUrl(null);
    setVideoTitle('');
    setVideoDescription('');
    if (videoInputRef.current) videoInputRef.current.value = '';
  };

  const handleUploadVideo = async (e: FormEvent) => {
    e.preventDefault();
    if (!queuedVideoFile) {
      setNotice({ type: 'error', message: 'Please choose a video file first.' });
      return;
    }

    setUploadingVideo(true);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append('file', queuedVideoFile);
      formData.append('title', videoTitle.trim() || fileStemToTitle(queuedVideoFile.name));
      formData.append('description', videoDescription.trim());
      formData.append('categoryId', videoCategoryId);
      formData.append('status', videoStatus);

      await adminApi.uploadVideo(formData);
      clearQueuedVideo();
      await refreshAll();
      setNotice({
        type: 'success',
        message: 'Video uploaded successfully and synced with portfolio.',
      });
    } catch (err) {
      if (!handleAuthError(err)) {
        setNotice({
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to upload video.',
        });
      }
    } finally {
      setUploadingVideo(false);
    }
  };

  // Edit / Toggle Status / Delete Media
  const openEditModal = (item: AdminMediaItem) => {
    setEditingItem(item);
    setEditTitle(item.title);
    setEditDescription(item.description || '');
    setEditCategoryId(item.categoryId);
    setEditStatus(item.status);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    if (!editTitle.trim()) {
      setNotice({ type: 'error', message: 'Media title cannot be empty.' });
      return;
    }

    setSavingEdit(true);
    try {
      await adminApi.updateMedia(editingItem.id, {
        title: editTitle.trim(),
        description: editDescription.trim(),
        categoryId: editCategoryId,
        status: editStatus,
      });
      setEditingItem(null);
      await refreshAll();
      setNotice({ type: 'success', message: 'Media details updated.' });
    } catch (err) {
      if (!handleAuthError(err)) {
        setNotice({
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to update media item.',
        });
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const handleQuickToggleStatus = async (item: AdminMediaItem) => {
    const nextStatus: MediaStatus = item.status === 'published' ? 'draft' : 'published';
    try {
      await adminApi.updateMedia(item.id, { status: nextStatus });
      await refreshAll();
      setNotice({
        type: 'success',
        message:
          nextStatus === 'published'
            ? `"${item.title}" is now published on the portfolio.`
            : `"${item.title}" moved to draft.`,
      });
    } catch (err) {
      if (!handleAuthError(err)) {
        setNotice({
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to update status.',
        });
      }
    }
  };

  const handleConfirmDeleteMedia = async () => {
    if (!deletingItem) return;
    setDeletingBusy(true);
    try {
      await adminApi.deleteMedia(deletingItem.id);
      const removedTitle = deletingItem.title;
      setDeletingItem(null);
      await refreshAll();
      setNotice({ type: 'success', message: `Removed "${removedTitle}" from portfolio.` });
    } catch (err) {
      if (!handleAuthError(err)) {
        setNotice({
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to delete media item.',
        });
      }
    } finally {
      setDeletingBusy(false);
    }
  };

  // Category CRUD Handlers
  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    setCreatingCat(true);
    setNotice(null);
    try {
      await adminApi.createCategory({
        name: newCatName.trim(),
        shortLabel: newCatShort.trim() || undefined,
        discipline: newCatDiscipline,
      });
      setNewCatName('');
      setNewCatShort('');
      await refreshAll();
      setNotice({ type: 'success', message: 'Category created.' });
    } catch (err) {
      if (!handleAuthError(err)) {
        setNotice({
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to create category.',
        });
      }
    } finally {
      setCreatingCat(false);
    }
  };

  const handleSaveCategoryEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingCat || !editCatName.trim()) return;
    setSavingCat(true);
    try {
      await adminApi.updateCategory(editingCat.id, {
        name: editCatName.trim(),
        shortLabel: editCatShort.trim() || editCatName.trim(),
      });
      setEditingCat(null);
      await refreshAll();
      setNotice({ type: 'success', message: 'Category updated.' });
    } catch (err) {
      if (!handleAuthError(err)) {
        setNotice({
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to update category.',
        });
      }
    } finally {
      setSavingCat(false);
    }
  };

  const handleConfirmDeleteCategory = async () => {
    if (!deletingCat) return;
    setDeletingCatBusy(true);
    try {
      await adminApi.deleteCategory(deletingCat.id);
      const name = deletingCat.name;
      setDeletingCat(null);
      await refreshAll();
      setNotice({ type: 'success', message: `Deleted category "${name}".` });
    } catch (err) {
      if (!handleAuthError(err)) {
        setNotice({
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to delete category.',
        });
      }
    } finally {
      setDeletingCatBusy(false);
    }
  };

  const navItems: Array<{
    id: DashboardTab;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    {
      id: 'media',
      label: 'Media Library',
      icon: Images,
      badge: overview ? overview.stats.totalPhotographs + overview.stats.totalVideos : undefined,
    },
    { id: 'upload-photos', label: 'Add Photographs', icon: ImagePlus },
    { id: 'upload-videos', label: 'Add Videos', icon: Video },
    {
      id: 'categories',
      label: 'Categories',
      icon: Tag,
      badge: categories.length || undefined,
    },
  ];

  const tabMeta: Record<DashboardTab, { title: string; subtitle: string }> = {
    overview: {
      title: 'Studio Overview',
      subtitle: 'Live portfolio inventory, publication counts, and recent uploads.',
    },
    media: {
      title: 'Media Library',
      subtitle: 'Browse, filter, edit metadata, publish or unpublish, and remove media.',
    },
    'upload-photos': {
      title: 'Add Photographs',
      subtitle: 'Upload single or multiple photographs with local preview and category assignment.',
    },
    'upload-videos': {
      title: 'Add Videos',
      subtitle: 'Upload reels, travel videos, event highlights, and montages with pre-publish playback.',
    },
    categories: {
      title: 'Category Management',
      subtitle: 'Organize photography genres and video editing categories.',
    },
  };

  const selectTab = (tab: DashboardTab) => {
    setActiveTab(tab);
    setSidebarOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-[#08080c] font-sans text-[#F3F4F6] selection:bg-[#A31515] selection:text-white">
      {/* Mobile Sidebar Scrim */}
      {sidebarOpen && (
        <div
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* CMS Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-white/10 bg-[#0d0d13] transition-transform duration-300 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
          <div>
            <div className="flex items-center text-lg font-black tracking-tight text-white uppercase">
              <span className="text-[#D81E2F]">P</span>
              <span>REETHAM.</span>
            </div>
            <p className="mt-0.5 font-mono text-[10px] tracking-[0.2em] text-gray-400 uppercase">
              Portfolio CMS
            </p>
          </div>
          <button
            type="button"
            aria-label="Close sidebar"
            onClick={() => setSidebarOpen(false)}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-gray-400 hover:bg-white/8 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Admin dashboard navigation" className="flex-1 space-y-1 p-3.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`flex min-h-[44px] w-full cursor-pointer items-center justify-between rounded-xl px-3.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'border border-[#D81E2F]/40 bg-[#D81E2F]/16 text-white'
                    : 'border border-transparent text-gray-400 hover:bg-white/[0.04] hover:text-gray-100'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`h-4 w-4 ${isActive ? 'text-[#FF7887]' : 'text-gray-400'}`}
                  />
                  <span>{item.label}</span>
                </span>
                {typeof item.badge === 'number' && (
                  <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-gray-300 tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-white/10 p-3.5">
          <button
            type="button"
            onClick={onNavigatePublic}
            className="flex min-h-[42px] w-full cursor-pointer items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 text-xs font-semibold tracking-wider text-gray-200 uppercase transition-colors hover:border-white/20 hover:bg-white/[0.07] hover:text-white"
          >
            <span>View Public Site</span>
            <ExternalLink className="h-3.5 w-3.5 text-gray-400" />
          </button>

          <button
            type="button"
            disabled={loggingOut}
            onClick={() => void handleLogout()}
            className="flex min-h-[42px] w-full cursor-pointer items-center justify-between rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 text-xs font-semibold tracking-wider text-red-200 uppercase transition-colors hover:bg-red-500/20 disabled:opacity-60"
          >
            <span>{loggingOut ? 'Signing Out...' : 'Logout'}</span>
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </aside>

      {/* Main CMS Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#08080c]/92 px-4 py-4 backdrop-blur-xl sm:px-7">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setSidebarOpen(true)}
              className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/[0.04] text-white hover:bg-white/[0.08] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-white sm:text-xl">
                {tabMeta[activeTab].title}
              </h1>
              <p className="hidden text-xs text-gray-400 sm:block">
                {tabMeta[activeTab].subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 font-mono text-[11px] text-gray-300 sm:inline-block">
              Signed in: <strong className="text-white">{userId}</strong>
            </span>
            <button
              type="button"
              onClick={() => void refreshAll()}
              aria-label="Refresh CMS data"
              className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-gray-300 transition-colors hover:border-white/25 hover:text-white"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => selectTab('upload-photos')}
              className="hidden min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl bg-[#D81E2F] px-3.5 text-xs font-bold tracking-wider text-white uppercase transition-colors hover:bg-[#ea2638] sm:inline-flex"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Upload</span>
            </button>
          </div>
        </header>

        {/* Feedback Banner */}
        {notice && (
          <div className="px-4 pt-4 sm:px-7">
            <div
              role="status"
              className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs sm:text-sm ${
                notice.type === 'success'
                  ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-200'
                  : 'border-red-500/35 bg-red-500/12 text-red-200'
              }`}
            >
              <span className="flex items-center gap-2.5">
                {notice.type === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                )}
                <span>{notice.message}</span>
              </span>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setNotice(null)}
                className="cursor-pointer rounded-lg p-1 text-current/75 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-7">
          {/* ================= OVERVIEW TAB ================= */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Real Database Stats */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  {
                    label: 'Total Photographs',
                    value: overview?.stats.totalPhotographs ?? 0,
                    sub: 'Stored portfolio photos',
                    icon: Images,
                  },
                  {
                    label: 'Total Videos',
                    value: overview?.stats.totalVideos ?? 0,
                    sub: 'Reels & visual edits',
                    icon: Film,
                  },
                  {
                    label: 'Published Items',
                    value: overview?.stats.totalPublished ?? 0,
                    sub: `${overview?.stats.totalDrafts ?? 0} saved as draft`,
                    icon: Sparkles,
                  },
                  {
                    label: 'Photography Categories',
                    value: overview?.stats.photographyCategoriesCount ?? 0,
                    sub: `${overview?.stats.videoCategoriesCount ?? 0} video categories`,
                    icon: Tag,
                  },
                ].map((stat) => {
                  const Icon = stat.icon;
                  return (
                    <div
                      key={stat.label}
                      className="rounded-2xl border border-white/10 bg-[#101016] p-5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[11px] font-semibold tracking-[0.14em] text-gray-400 uppercase">
                          {stat.label}
                        </span>
                        <Icon className="h-4 w-4 text-[#FF7887]" />
                      </div>
                      <p className="mt-3 text-3xl font-black text-white tabular-nums">
                        {loadingOverview ? '—' : stat.value}
                      </p>
                      <p className="mt-1 text-xs text-gray-400">{stat.sub}</p>
                    </div>
                  );
                })}
              </div>

              {/* Quick Actions */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => selectTab('upload-photos')}
                  className="flex cursor-pointer items-center justify-between rounded-2xl border border-white/10 bg-[#101016] p-4 text-left transition-colors hover:border-[#D81E2F]/45 hover:bg-[#141219]"
                >
                  <div>
                    <p className="text-sm font-bold text-white">Add Photographs</p>
                    <p className="mt-0.5 text-xs text-gray-400">
                      Multi-upload with drag & drop
                    </p>
                  </div>
                  <ImagePlus className="h-5 w-5 text-[#FF7887]" />
                </button>

                <button
                  type="button"
                  onClick={() => selectTab('upload-videos')}
                  className="flex cursor-pointer items-center justify-between rounded-2xl border border-white/10 bg-[#101016] p-4 text-left transition-colors hover:border-[#D81E2F]/45 hover:bg-[#141219]"
                >
                  <div>
                    <p className="text-sm font-bold text-white">Add Video / Reel</p>
                    <p className="mt-0.5 text-xs text-gray-400">
                      Preview before publishing
                    </p>
                  </div>
                  <Video className="h-5 w-5 text-[#FF7887]" />
                </button>

                <button
                  type="button"
                  onClick={() => selectTab('categories')}
                  className="flex cursor-pointer items-center justify-between rounded-2xl border border-white/10 bg-[#101016] p-4 text-left transition-colors hover:border-[#D81E2F]/45 hover:bg-[#141219]"
                >
                  <div>
                    <p className="text-sm font-bold text-white">Manage Categories</p>
                    <p className="mt-0.5 text-xs text-gray-400">
                      Add or rename photo & video genres
                    </p>
                  </div>
                  <FolderPlus className="h-5 w-5 text-[#FF7887]" />
                </button>
              </div>

              {/* Recently Uploaded Media */}
              <div className="rounded-2xl border border-white/10 bg-[#101016]">
                <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
                  <h2 className="text-sm font-bold tracking-wider text-white uppercase">
                    Recently Uploaded Media
                  </h2>
                  <button
                    type="button"
                    onClick={() => selectTab('media')}
                    className="cursor-pointer font-mono text-xs text-[#FF7887] hover:underline"
                  >
                    Open Media Library →
                  </button>
                </div>

                {loadingOverview ? (
                  <div className="flex items-center justify-center py-12 text-gray-400">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    <span className="text-sm">Loading media activity...</span>
                  </div>
                ) : !overview || overview.recentMedia.length === 0 ? (
                  <div className="py-12 text-center text-sm text-gray-400">
                    No media items yet. Upload photographs or videos to begin.
                  </div>
                ) : (
                  <div className="divide-y divide-white/8">
                    {overview.recentMedia.map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                      >
                        <div className="flex min-w-0 items-center gap-3.5">
                          <div className="h-12 w-16 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#07070a]">
                            {item.mediaType === 'video' ? (
                              <video
                                src={item.src}
                                muted
                                playsInline
                                preload="metadata"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <img
                                src={item.src}
                                alt={item.title}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-white">
                              {item.title}
                            </p>
                            <p className="mt-0.5 truncate font-mono text-[11px] text-gray-400">
                              {item.categoryName} · {item.extension} ·{' '}
                              <span className="tabular-nums">{formatDate(item.createdAt)}</span>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                              item.status === 'published'
                                ? 'border border-emerald-500/35 bg-emerald-500/12 text-emerald-300'
                                : 'border border-amber-500/35 bg-amber-500/12 text-amber-300'
                            }`}
                          >
                            {item.status}
                          </span>
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="cursor-pointer rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-gray-300 hover:border-white/25 hover:text-white"
                          >
                            Edit
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= ADD PHOTOGRAPHS TAB ================= */}
          {activeTab === 'upload-photos' && (
            <form onSubmit={handleUploadPhotos} className="space-y-6">
              <div className="grid grid-cols-1 gap-4 rounded-2xl border border-white/10 bg-[#101016] p-5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="default-photo-cat"
                    className="mb-1.5 block font-mono text-[11px] font-semibold tracking-[0.14em] text-gray-300 uppercase"
                  >
                    Default Photography Category
                  </label>
                  <select
                    id="default-photo-cat"
                    value={defaultPhotoCategory}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDefaultPhotoCategory(val);
                      setPhotoQueue((prev) =>
                        prev.map((p) => ({ ...p, categoryId: val }))
                      );
                    }}
                    className="glass-input h-11 w-full rounded-xl px-3.5 text-sm text-white focus:outline-none"
                  >
                    {photoCategories.map((cat) => (
                      <option key={cat.id} value={cat.id} className="bg-[#101016]">
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="default-photo-status"
                    className="mb-1.5 block font-mono text-[11px] font-semibold tracking-[0.14em] text-gray-300 uppercase"
                  >
                    Publication Mode
                  </label>
                  <select
                    id="default-photo-status"
                    value={defaultPhotoStatus}
                    onChange={(e) => {
                      const val = e.target.value as MediaStatus;
                      setDefaultPhotoStatus(val);
                      setPhotoQueue((prev) => prev.map((p) => ({ ...p, status: val })));
                    }}
                    className="glass-input h-11 w-full rounded-xl px-3.5 text-sm text-white focus:outline-none"
                  >
                    <option value="published" className="bg-[#101016]">
                      Publish Immediately
                    </option>
                    <option value="draft" className="bg-[#101016]">
                      Save as Draft
                    </option>
                  </select>
                </div>
              </div>

              {/* Multi-Photo Drag & Drop Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setPhotoDragOver(true);
                }}
                onDragLeave={() => setPhotoDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setPhotoDragOver(false);
                  if (e.dataTransfer.files.length > 0) {
                    appendPhotosToQueue(e.dataTransfer.files);
                  }
                }}
                className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
                  photoDragOver
                    ? 'border-[#D81E2F] bg-[#D81E2F]/10'
                    : 'border-white/15 bg-[#101016] hover:border-white/30'
                }`}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D81E2F]/35 bg-[#D81E2F]/12 text-[#FF7887]">
                  <Upload className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-semibold text-white">
                  Drag and drop multiple photographs here
                </p>
                <p className="mt-1 text-xs text-gray-400">
                  JPG, JPEG, PNG, WEBP, AVIF · Up to 20 MB per photo · Max 25 per batch
                </p>
                <input
                  ref={photoInputRef}
                  type="file"
                  multiple
                  accept=".jpg,.jpeg,.png,.webp,.avif,image/jpeg,image/png,image/webp,image/avif"
                  onChange={(e) => {
                    if (e.target.files) {
                      appendPhotosToQueue(e.target.files);
                      e.target.value = '';
                    }
                  }}
                  className="sr-only"
                />
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="mt-4 min-h-[42px] cursor-pointer rounded-xl border border-white/15 bg-white/[0.06] px-5 text-xs font-bold tracking-wider text-white uppercase hover:bg-white/[0.12]"
                >
                  Select Photographs
                </button>
              </div>

              {/* Pre-Upload Preview Queue */}
              {photoQueue.length > 0 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-sm font-bold tracking-wider text-white uppercase tabular-nums">
                      Ready to Upload ({photoQueue.length})
                    </h2>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={clearPhotoQueue}
                        disabled={uploadingPhotos}
                        className="cursor-pointer rounded-xl border border-white/12 px-3.5 py-2 text-xs font-semibold text-gray-300 hover:text-white"
                      >
                        Clear All
                      </button>
                      <button
                        type="submit"
                        disabled={uploadingPhotos}
                        className="glass-red flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl px-5 text-xs font-bold tracking-wider text-white uppercase disabled:opacity-60"
                      >
                        {uploadingPhotos ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Uploading...</span>
                          </>
                        ) : (
                          <>
                            <Upload className="h-4 w-4" />
                            <span>
                              Upload {photoQueue.length} Photograph
                              {photoQueue.length === 1 ? '' : 's'}
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {photoQueue.map((item) => (
                      <div
                        key={item.localId}
                        className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-[#101016] p-4 sm:flex-row"
                      >
                        <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#07070a] sm:w-40">
                          <img
                            src={item.previewUrl}
                            alt={item.title}
                            className="h-full w-full object-cover"
                          />
                          <button
                            type="button"
                            aria-label={`Remove ${item.file.name}`}
                            onClick={() => removeQueuedPhoto(item.localId)}
                            className="absolute top-2 right-2 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-black/75 text-white hover:bg-[#D81E2F]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                          <span className="absolute bottom-2 left-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-gray-200 tabular-nums">
                            {formatBytes(item.file.size)}
                          </span>
                        </div>

                        <div className="min-w-0 flex-1 space-y-2.5">
                          <input
                            type="text"
                            value={item.title}
                            onChange={(e) =>
                              setPhotoQueue((prev) =>
                                prev.map((q) =>
                                  q.localId === item.localId
                                    ? { ...q, title: e.target.value }
                                    : q
                                )
                              )
                            }
                            placeholder="Photograph title"
                            className="glass-input h-9 w-full rounded-lg px-3 text-xs text-white focus:outline-none"
                          />

                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) =>
                              setPhotoQueue((prev) =>
                                prev.map((q) =>
                                  q.localId === item.localId
                                    ? { ...q, description: e.target.value }
                                    : q
                                )
                              )
                            }
                            placeholder="Optional description or story note"
                            className="glass-input h-9 w-full rounded-lg px-3 text-xs text-white placeholder-gray-500 focus:outline-none"
                          />

                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={item.categoryId}
                              onChange={(e) =>
                                setPhotoQueue((prev) =>
                                  prev.map((q) =>
                                    q.localId === item.localId
                                      ? { ...q, categoryId: e.target.value }
                                      : q
                                  )
                                )
                              }
                              className="glass-input h-9 w-full rounded-lg px-2.5 text-xs text-white focus:outline-none"
                            >
                              {photoCategories.map((cat) => (
                                <option key={cat.id} value={cat.id} className="bg-[#101016]">
                                  {cat.name}
                                </option>
                              ))}
                            </select>

                            <select
                              value={item.status}
                              onChange={(e) =>
                                setPhotoQueue((prev) =>
                                  prev.map((q) =>
                                    q.localId === item.localId
                                      ? { ...q, status: e.target.value as MediaStatus }
                                      : q
                                  )
                                )
                              }
                              className="glass-input h-9 w-full rounded-lg px-2.5 text-xs text-white focus:outline-none"
                            >
                              <option value="published" className="bg-[#101016]">
                                Publish
                              </option>
                              <option value="draft" className="bg-[#101016]">
                                Draft
                              </option>
                            </select>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#101016] px-5 py-4">
                <p className="text-xs text-gray-400">
                  Want to edit titles, switch categories, or delete existing photographs?
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setFilterType('image');
                    setFilterCategory('all');
                    selectTab('media');
                  }}
                  className="cursor-pointer font-mono text-xs font-semibold text-[#FF7887] hover:underline"
                >
                  Manage Existing Photographs →
                </button>
              </div>
            </form>
          )}

          {/* ================= ADD VIDEOS TAB ================= */}
          {activeTab === 'upload-videos' && (
            <form onSubmit={handleUploadVideo} className="space-y-6">
              {!queuedVideoFile ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setVideoDragOver(true);
                  }}
                  onDragLeave={() => setVideoDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setVideoDragOver(false);
                    selectVideoFile(e.dataTransfer.files[0]);
                  }}
                  className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors ${
                    videoDragOver
                      ? 'border-[#D81E2F] bg-[#D81E2F]/10'
                      : 'border-white/15 bg-[#101016] hover:border-white/30'
                  }`}
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D81E2F]/35 bg-[#D81E2F]/12 text-[#FF7887]">
                    <Film className="h-5 w-5" />
                  </div>
                  <p className="mt-3 text-sm font-semibold text-white">
                    Drag and drop a video file here
                  </p>
                  <p className="mt-1 text-xs text-gray-400">
                    MP4, WEBM, MOV, M4V · Maximum size 150 MB
                  </p>
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept=".mp4,.webm,.mov,.m4v,video/mp4,video/webm,video/quicktime"
                    onChange={(e) => selectVideoFile(e.target.files?.[0])}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="mt-4 min-h-[42px] cursor-pointer rounded-xl border border-white/15 bg-white/[0.06] px-5 text-xs font-bold tracking-wider text-white uppercase hover:bg-white/[0.12]"
                  >
                    Choose Video File
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-6 rounded-2xl border border-white/10 bg-[#101016] p-5 lg:grid-cols-2">
                  {/* Live Video Preview */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] font-semibold tracking-[0.14em] text-gray-300 uppercase">
                        Pre-Publish Video Preview
                      </span>
                      <button
                        type="button"
                        onClick={clearQueuedVideo}
                        disabled={uploadingVideo}
                        className="cursor-pointer font-mono text-xs text-gray-400 hover:text-white"
                      >
                        Replace File
                      </button>
                    </div>
                    <div className="overflow-hidden rounded-xl border border-white/10 bg-[#07070a]">
                      {queuedVideoPreviewUrl && (
                        <video
                          src={queuedVideoPreviewUrl}
                          controls
                          muted
                          playsInline
                          className="max-h-[360px] w-full object-contain"
                        />
                      )}
                    </div>
                    <p className="font-mono text-xs text-gray-400 tabular-nums">
                      {queuedVideoFile.name} · {formatBytes(queuedVideoFile.size)}
                    </p>
                  </div>

                  {/* Video Details Form */}
                  <div className="space-y-4">
                    <div>
                      <label
                        htmlFor="video-title-input"
                        className="mb-1.5 block font-mono text-[11px] font-semibold tracking-[0.14em] text-gray-300 uppercase"
                      >
                        Video Title
                      </label>
                      <input
                        id="video-title-input"
                        type="text"
                        required
                        value={videoTitle}
                        onChange={(e) => setVideoTitle(e.target.value)}
                        placeholder="e.g. Monsoon Mist Reel"
                        className="glass-input h-11 w-full rounded-xl px-4 text-sm text-white placeholder-gray-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="video-category-select"
                        className="mb-1.5 block font-mono text-[11px] font-semibold tracking-[0.14em] text-gray-300 uppercase"
                      >
                        Video Editing Category
                      </label>
                      <select
                        id="video-category-select"
                        value={videoCategoryId}
                        onChange={(e) => setVideoCategoryId(e.target.value)}
                        className="glass-input h-11 w-full rounded-xl px-3.5 text-sm text-white focus:outline-none"
                      >
                        {videoCategories.map((cat) => (
                          <option key={cat.id} value={cat.id} className="bg-[#101016]">
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="video-desc-input"
                        className="mb-1.5 block font-mono text-[11px] font-semibold tracking-[0.14em] text-gray-300 uppercase"
                      >
                        Description (Optional)
                      </label>
                      <textarea
                        id="video-desc-input"
                        rows={3}
                        value={videoDescription}
                        onChange={(e) => setVideoDescription(e.target.value)}
                        placeholder="Optional story context or edit notes..."
                        className="glass-input w-full rounded-xl px-4 py-3 text-sm text-white placeholder-gray-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="video-status-select"
                        className="mb-1.5 block font-mono text-[11px] font-semibold tracking-[0.14em] text-gray-300 uppercase"
                      >
                        Publication Status
                      </label>
                      <select
                        id="video-status-select"
                        value={videoStatus}
                        onChange={(e) => setVideoStatus(e.target.value as MediaStatus)}
                        className="glass-input h-11 w-full rounded-xl px-3.5 text-sm text-white focus:outline-none"
                      >
                        <option value="published" className="bg-[#101016]">
                          Publish to Portfolio
                        </option>
                        <option value="draft" className="bg-[#101016]">
                          Save as Draft
                        </option>
                      </select>
                    </div>

                    <button
                      type="submit"
                      disabled={uploadingVideo}
                      className="glass-red flex min-h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-5 text-xs font-bold tracking-wider text-white uppercase disabled:opacity-60"
                    >
                      {uploadingVideo ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Uploading Video...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="h-4 w-4" />
                          <span>
                            {videoStatus === 'published'
                              ? 'Upload & Publish Video'
                              : 'Save Video as Draft'}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#101016] px-5 py-4">
                <p className="text-xs text-gray-400">
                  Manage existing reels, travel videos, event highlights, or draft videos.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setFilterType('video');
                    setFilterCategory('all');
                    selectTab('media');
                  }}
                  className="cursor-pointer font-mono text-xs font-semibold text-[#FF7887] hover:underline"
                >
                  Manage Existing Videos →
                </button>
              </div>
            </form>
          )}

          {/* ================= MEDIA LIBRARY TAB ================= */}
          {activeTab === 'media' && (
            <div className="space-y-5">
              {/* Search & Filter Toolbar */}
              <div className="grid grid-cols-1 gap-3 rounded-2xl border border-white/10 bg-[#101016] p-4 sm:grid-cols-2 lg:grid-cols-5">
                <div className="relative lg:col-span-2">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by title, filename, category..."
                    className="glass-input h-10 w-full rounded-xl pr-3 pl-10 text-xs text-white placeholder-gray-500 focus:outline-none"
                  />
                </div>

                <select
                  aria-label="Filter by media type"
                  value={filterType}
                  onChange={(e) =>
                    setFilterType(e.target.value as 'all' | 'image' | 'video')
                  }
                  className="glass-input h-10 rounded-xl px-3 text-xs text-white focus:outline-none"
                >
                  <option value="all" className="bg-[#101016]">
                    All Media Types
                  </option>
                  <option value="image" className="bg-[#101016]">
                    Photographs Only
                  </option>
                  <option value="video" className="bg-[#101016]">
                    Videos Only
                  </option>
                </select>

                <select
                  aria-label="Filter by category"
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                  className="glass-input h-10 rounded-xl px-3 text-xs text-white focus:outline-none"
                >
                  <option value="all" className="bg-[#101016]">
                    All Categories
                  </option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id} className="bg-[#101016]">
                      {cat.name}
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Filter by status"
                    value={filterStatus}
                    onChange={(e) =>
                      setFilterStatus(
                        e.target.value as 'all' | 'published' | 'draft'
                      )
                    }
                    className="glass-input h-10 rounded-xl px-2.5 text-xs text-white focus:outline-none"
                  >
                    <option value="all" className="bg-[#101016]">
                      All Status
                    </option>
                    <option value="published" className="bg-[#101016]">
                      Published
                    </option>
                    <option value="draft" className="bg-[#101016]">
                      Draft
                    </option>
                  </select>

                  <select
                    aria-label="Sort media"
                    value={sortBy}
                    onChange={(e) =>
                      setSortBy(
                        e.target.value as
                          | 'newest'
                          | 'oldest'
                          | 'title-asc'
                          | 'title-desc'
                      )
                    }
                    className="glass-input h-10 rounded-xl px-2.5 text-xs text-white focus:outline-none"
                  >
                    <option value="newest" className="bg-[#101016]">
                      Newest
                    </option>
                    <option value="oldest" className="bg-[#101016]">
                      Oldest
                    </option>
                    <option value="title-asc" className="bg-[#101016]">
                      A → Z
                    </option>
                    <option value="title-desc" className="bg-[#101016]">
                      Z → A
                    </option>
                  </select>
                </div>
              </div>

              {/* Visual Media Grid */}
              {loadingMedia ? (
                <div className="flex items-center justify-center rounded-2xl border border-white/10 bg-[#101016] py-16 text-gray-400">
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  <span className="text-sm">Loading portfolio media...</span>
                </div>
              ) : mediaItems.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-[#101016] px-6 py-14 text-center">
                  <p className="text-sm font-semibold text-white">
                    No matching media items found
                  </p>
                  <p className="mt-1 text-xs text-gray-400">
                    Try adjusting your search or filters, or upload new photographs and videos.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {mediaItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#101016]"
                    >
                      <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-white/8 bg-[#07070a]">
                        {item.mediaType === 'video' ? (
                          <video
                            src={item.src}
                            muted
                            loop
                            playsInline
                            preload="metadata"
                            onMouseEnter={(e) => {
                              const p = e.currentTarget.play();
                              if (p && typeof p.catch === 'function') p.catch(() => {});
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.pause();
                              e.currentTarget.currentTime = 0;
                            }}
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <img
                            src={item.src}
                            alt={item.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        )}

                        <span
                          className={`absolute top-2.5 left-2.5 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase backdrop-blur-md ${
                            item.status === 'published'
                              ? 'border border-emerald-400/40 bg-emerald-950/80 text-emerald-200'
                              : 'border border-amber-400/40 bg-amber-950/80 text-amber-200'
                          }`}
                        >
                          {item.status}
                        </span>

                        <span className="absolute top-2.5 right-2.5 rounded-md bg-black/75 px-2 py-0.5 font-mono text-[10px] text-gray-200 uppercase">
                          {item.extension}
                        </span>
                      </div>

                      <div className="flex flex-1 flex-col justify-between p-4">
                        <div>
                          <p className="truncate font-mono text-[11px] font-semibold tracking-wider text-[#FF7887] uppercase">
                            {item.categoryName}
                          </p>
                          <h3 className="mt-1 line-clamp-1 text-sm font-bold text-white">
                            {item.title}
                          </h3>
                          {item.description && (
                            <p className="mt-1 line-clamp-2 text-xs text-gray-400">
                              {item.description}
                            </p>
                          )}
                        </div>

                        <div className="mt-4 space-y-3 border-t border-white/8 pt-3">
                          <div className="flex items-center justify-between font-mono text-[11px] text-gray-400 tabular-nums">
                            <span>{formatDate(item.createdAt)}</span>
                            <span>{formatBytes(item.fileSize)}</span>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleQuickToggleStatus(item)}
                              className="flex-1 cursor-pointer rounded-lg border border-white/12 bg-white/[0.04] py-1.5 text-[11px] font-semibold text-gray-200 transition-colors hover:border-white/25 hover:text-white"
                            >
                              {item.status === 'published' ? 'Set Draft' : 'Publish'}
                            </button>
                            <button
                              type="button"
                              aria-label={`Edit ${item.title}`}
                              onClick={() => openEditModal(item)}
                              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-gray-200 hover:border-white/25 hover:text-white"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${item.title}`}
                              onClick={() => setDeletingItem(item)}
                              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-red-500/25 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ================= CATEGORIES TAB ================= */}
          {activeTab === 'categories' && (
            <div className="space-y-6">
              {/* Add Custom Category */}
              <form
                onSubmit={handleCreateCategory}
                className="rounded-2xl border border-white/10 bg-[#101016] p-5"
              >
                <h2 className="text-sm font-bold tracking-wider text-white uppercase">
                  Create Custom Category
                </h2>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <input
                    type="text"
                    required
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="Category name (e.g. Astrophotography)"
                    className="glass-input h-11 rounded-xl px-3.5 text-sm text-white placeholder-gray-500 focus:outline-none sm:col-span-2"
                  />
                  <input
                    type="text"
                    value={newCatShort}
                    onChange={(e) => setNewCatShort(e.target.value)}
                    placeholder="Short filter label (optional)"
                    className="glass-input h-11 rounded-xl px-3.5 text-sm text-white placeholder-gray-500 focus:outline-none"
                  />
                  <select
                    value={newCatDiscipline}
                    onChange={(e) =>
                      setNewCatDiscipline(e.target.value as MediaDiscipline)
                    }
                    className="glass-input h-11 rounded-xl px-3 text-sm text-white focus:outline-none"
                  >
                    <option value="Photography" className="bg-[#101016]">
                      Photography
                    </option>
                    <option value="Video Editing" className="bg-[#101016]">
                      Video Editing
                    </option>
                  </select>
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={creatingCat}
                    className="glass-red flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl px-5 text-xs font-bold tracking-wider text-white uppercase disabled:opacity-60"
                  >
                    {creatingCat ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    <span>Add Category</span>
                  </button>
                </div>
              </form>

              {/* Category Lists Split by Discipline */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {(
                  [
                    { title: 'Photography Categories', items: photoCategories },
                    { title: 'Video Editing Categories', items: videoCategories },
                  ] as const
                ).map((group) => (
                  <div
                    key={group.title}
                    className="rounded-2xl border border-white/10 bg-[#101016]"
                  >
                    <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
                      <h3 className="text-sm font-bold tracking-wider text-white uppercase">
                        {group.title}
                      </h3>
                      <span className="font-mono text-xs text-gray-400 tabular-nums">
                        {group.items.length}
                      </span>
                    </div>

                    <div className="divide-y divide-white/8">
                      {group.items.map((cat) => (
                        <div
                          key={cat.id}
                          className="flex items-center justify-between gap-3 px-5 py-3.5"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="truncate text-sm font-semibold text-white">
                                {cat.name}
                              </p>
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase ${
                                  cat.isBuiltIn
                                    ? 'bg-white/8 text-gray-400'
                                    : 'bg-[#D81E2F]/20 text-[#FF7887]'
                                }`}
                              >
                                {cat.isBuiltIn ? 'Core' : 'Custom'}
                              </span>
                            </div>
                            <p className="mt-0.5 font-mono text-[11px] text-gray-400 tabular-nums">
                              Tab: {cat.shortLabel} · {cat.publishedCount} published /{' '}
                              {cat.itemCount} total
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Edit ${cat.name}`}
                              onClick={() => {
                                setEditingCat(cat);
                                setEditCatName(cat.name);
                                setEditCatShort(cat.shortLabel);
                              }}
                              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-white/12 text-gray-300 hover:border-white/25 hover:text-white"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            {!cat.isBuiltIn && (
                              <button
                                type="button"
                                aria-label={`Delete ${cat.name}`}
                                onClick={() => setDeletingCat(cat)}
                                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-red-500/25 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* ================= EDIT MEDIA MODAL ================= */}
      {editingItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-media-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setEditingItem(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl border border-white/15 bg-[#101016] p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <h2 id="edit-media-title" className="text-base font-bold text-white uppercase">
                Edit Media Details
              </h2>
              <button
                type="button"
                aria-label="Close edit modal"
                onClick={() => setEditingItem(null)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-gray-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 block font-mono text-[11px] font-semibold text-gray-300 uppercase">
                  Title
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="glass-input h-11 w-full rounded-xl px-3.5 text-sm text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block font-mono text-[11px] font-semibold text-gray-300 uppercase">
                  Description (Optional)
                </label>
                <textarea
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block font-mono text-[11px] font-semibold text-gray-300 uppercase">
                    Category
                  </label>
                  <select
                    value={editCategoryId}
                    onChange={(e) => setEditCategoryId(e.target.value)}
                    className="glass-input h-11 w-full rounded-xl px-3 text-sm text-white focus:outline-none"
                  >
                    {(editingItem.mediaType === 'video'
                      ? videoCategories
                      : photoCategories
                    ).map((cat) => (
                      <option key={cat.id} value={cat.id} className="bg-[#101016]">
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block font-mono text-[11px] font-semibold text-gray-300 uppercase">
                    Status
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as MediaStatus)}
                    className="glass-input h-11 w-full rounded-xl px-3 text-sm text-white focus:outline-none"
                  >
                    <option value="published" className="bg-[#101016]">
                      Published
                    </option>
                    <option value="draft" className="bg-[#101016]">
                      Draft
                    </option>
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="cursor-pointer rounded-xl border border-white/12 px-4 py-2.5 text-xs font-semibold text-gray-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="glass-red flex cursor-pointer items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold tracking-wider text-white uppercase disabled:opacity-60"
              >
                {savingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Save Changes</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= DELETE MEDIA CONFIRMATION MODAL ================= */}
      {deletingItem && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setDeletingItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-red-500/25 bg-[#101016] p-6 shadow-2xl"
          >
            <h2 className="text-base font-bold text-white uppercase">Confirm Deletion</h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-300">
              Remove <strong>{deletingItem.title}</strong> from your portfolio?
              {!deletingItem.isSeeded &&
                ' The uploaded file will also be permanently deleted from server storage.'}
            </p>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => setDeletingItem(null)}
                className="cursor-pointer rounded-xl border border-white/12 px-4 py-2.5 text-xs font-semibold text-gray-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => void handleConfirmDeleteMedia()}
                className="flex cursor-pointer items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-xs font-bold tracking-wider text-white uppercase hover:bg-red-500 disabled:opacity-60"
              >
                {deletingBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Delete Item</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= EDIT CATEGORY MODAL ================= */}
      {editingCat && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setEditingCat(null)}
        >
          <form
            onSubmit={handleSaveCategoryEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-white/15 bg-[#101016] p-6 shadow-2xl"
          >
            <h2 className="text-base font-bold text-white uppercase">Edit Category</h2>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1.5 block font-mono text-[11px] text-gray-300 uppercase">
                  Full Category Name
                </label>
                <input
                  type="text"
                  required
                  value={editCatName}
                  onChange={(e) => setEditCatName(e.target.value)}
                  className="glass-input h-11 w-full rounded-xl px-3.5 text-sm text-white focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[11px] text-gray-300 uppercase">
                  Short Filter Tab Label
                </label>
                <input
                  type="text"
                  required
                  value={editCatShort}
                  onChange={(e) => setEditCatShort(e.target.value)}
                  className="glass-input h-11 w-full rounded-xl px-3.5 text-sm text-white focus:outline-none"
                />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditingCat(null)}
                className="cursor-pointer rounded-xl border border-white/12 px-4 py-2.5 text-xs font-semibold text-gray-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCat}
                className="glass-red flex cursor-pointer items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold tracking-wider text-white uppercase"
              >
                {savingCat && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Save Category</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ================= DELETE CATEGORY MODAL ================= */}
      {deletingCat && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setDeletingCat(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-red-500/25 bg-[#101016] p-6 shadow-2xl"
          >
            <h2 className="text-base font-bold text-white uppercase">
              Delete Custom Category
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-gray-300">
              Delete <strong>{deletingCat.name}</strong>? Categories with existing media items
              must be emptied before deletion.
            </p>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeletingCat(null)}
                className="cursor-pointer rounded-xl border border-white/12 px-4 py-2.5 text-xs font-semibold text-gray-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingCatBusy}
                onClick={() => void handleConfirmDeleteCategory()}
                className="flex cursor-pointer items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-xs font-bold tracking-wider text-white uppercase hover:bg-red-500 disabled:opacity-60"
              >
                {deletingCatBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Delete Category</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
