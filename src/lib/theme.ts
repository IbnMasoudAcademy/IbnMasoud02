export type ThemeMode = 'light' | 'dark';
export type FontSizeKey = 'sm' | 'md' | 'lg';

const THEME_KEY = 'ims_v4_theme';
const FONT_KEY = 'ims_v4_font_size';

const FONT_SCALE_MAP: Record<FontSizeKey, string> = {
  sm: '0.95',
  md: '1',
  lg: '1.15',
};

export const FONT_LABEL_AR: Record<FontSizeKey, string> = {
  sm: 'ع-',
  md: 'ع',
  lg: 'ع+',
};

export function getSavedTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore
  }
  return 'light';
}

export function applyTheme(mode: ThemeMode) {
  const root = document.documentElement;
  if (mode === 'dark') root.classList.add('dark');
  else root.classList.remove('dark');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', mode === 'dark' ? '#0C1310' : '#0F5132');
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    // ignore
  }
}

export function getSavedFontSize(): FontSizeKey {
  try {
    const saved = localStorage.getItem(FONT_KEY);
    if (saved === 'sm' || saved === 'md' || saved === 'lg') return saved;
  } catch {
    // ignore
  }
  return 'md';
}

export function applyFontSize(size: FontSizeKey) {
  document.documentElement.style.setProperty('--font-scale', FONT_SCALE_MAP[size]);
  try {
    localStorage.setItem(FONT_KEY, size);
  } catch {
    // ignore
  }
}
