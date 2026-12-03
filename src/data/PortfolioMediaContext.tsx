import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  portfolioData,
  type CategoryFilterOption,
  type ProjectItem,
} from './portfolioData';

interface PortfolioMediaState {
  folderExists: boolean;
  categories: CategoryFilterOption[];
  items: ProjectItem[];
  photographyGenreCount: number;
  refreshMedia: () => Promise<void>;
}

const PortfolioMediaContext = createContext<PortfolioMediaState>({
  folderExists: portfolioData.projectsSection.folderExists,
  categories: portfolioData.projectsSection.categories,
  items: portfolioData.projectsSection.items,
  photographyGenreCount: 6,
  refreshMedia: async () => {},
});

export function PortfolioMediaProvider({ children }: { children: ReactNode }) {
  const [folderExists, setFolderExists] = useState<boolean>(
    portfolioData.projectsSection.folderExists
  );
  const [categories, setCategories] = useState<CategoryFilterOption[]>(
    portfolioData.projectsSection.categories
  );
  const [items, setItems] = useState<ProjectItem[]>(
    portfolioData.projectsSection.items
  );
  const [photographyGenreCount, setPhotographyGenreCount] = useState<number>(6);

  const refreshMedia = useCallback(async () => {
    try {
      const response = await fetch('/api/portfolio/media', {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) return;
      const payload = (await response.json()) as {
        folderExists?: boolean;
        categories?: CategoryFilterOption[];
        items?: ProjectItem[];
        stats?: { photographyGenreCount?: number };
      };

      if (typeof payload.folderExists === 'boolean') {
        setFolderExists(payload.folderExists);
      }
      if (Array.isArray(payload.categories) && payload.categories.length > 0) {
        setCategories(payload.categories);
      }
      if (Array.isArray(payload.items)) {
        setItems(payload.items);
      }
      if (typeof payload.stats?.photographyGenreCount === 'number') {
        setPhotographyGenreCount(payload.stats.photographyGenreCount);
      }
    } catch {
      // Keep static fallback intact if offline or API unavailable
    }
  }, []);

  useEffect(() => {
    void refreshMedia();
  }, [refreshMedia]);

  const value = useMemo(
    () => ({
      folderExists,
      categories,
      items,
      photographyGenreCount,
      refreshMedia,
    }),
    [folderExists, categories, items, photographyGenreCount, refreshMedia]
  );

  return (
    <PortfolioMediaContext.Provider value={value}>
      {children}
    </PortfolioMediaContext.Provider>
  );
}

export function usePortfolioMedia() {
  return useContext(PortfolioMediaContext);
}
