export type ThemeMode = 'light' | 'dark';
export type ThemeStyle = 'classic' | 'heritage';
export type ReadingFontKey = 'modern' | 'naskh';
export type FontSizeKey = 'sm' | 'md' | 'lg' | 'xl';

const THEME_KEY = 'ims_v4_theme';
const THEME_STYLE_KEY = 'ims_v4_theme_style';
const FONT_KEY = 'ims_v4_font_size';
const READING_FONT_KEY = 'ims_v4_reading_font';
const TASHKEEL_KEY = 'ims_v4_show_tashkeel';
const TEACHER_MODE_KEY = 'ims_v4_teacher_mode';

const FONT_SCALE_MAP: Record<FontSizeKey, string> = {
  sm: '0.92',
  md: '1',
  lg: '1.12',
  xl: '1.22',
};

export const FONT_LABEL_AR: Record<FontSizeKey, string> = {
  sm: 'ع-',
  md: 'ع',
  lg: 'ع+',
  xl: 'ع++',
};

export const FONT_NAME_AR: Record<FontSizeKey, string> = {
  sm: 'صغير',
  md: 'عادي',
  lg: 'كبير',
  xl: 'كبير جداً',
};

export const THEME_STYLE_LABEL_AR: Record<ThemeStyle, string> = {
  heritage: 'التراثي الورقي',
  classic: 'الأصلي الأخضر',
};

export const READING_FONT_STACK: Record<ReadingFontKey, string> = {
  naskh: '"Noto Naskh Arabic", "IBM Plex Sans Arabic", "Noto Sans Arabic", Georgia, serif',
  modern: '"IBM Plex Sans Arabic", "Noto Sans Arabic", Tahoma, system-ui, sans-serif',
};

export function getThemeStatusBarColor(mode: ThemeMode, style: ThemeStyle): string {
  if (style === 'heritage') {
    return mode === 'dark' ? '#121716' : '#F6F3EC';
  }
  return mode === 'dark' ? '#0C1310' : '#FAFBF9';
}

export function getSavedTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore
  }
  return 'light';
}

export function getSavedThemeStyle(): ThemeStyle {
  try {
    const saved = localStorage.getItem(THEME_STYLE_KEY);
    if (saved === 'classic' || saved === 'heritage') return saved;
  } catch {
    // ignore
  }
  return 'heritage';
}

export function applyTheme(mode: ThemeMode, style: ThemeStyle = getSavedThemeStyle()) {
  const root = document.documentElement;
  if (mode === 'dark') root.classList.add('dark');
  else root.classList.remove('dark');
  root.dataset.style = style;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', getThemeStatusBarColor(mode, style));
  try {
    localStorage.setItem(THEME_KEY, mode);
    localStorage.setItem(THEME_STYLE_KEY, style);
  } catch {
    // ignore
  }
}

export function getSavedFontSize(): FontSizeKey {
  try {
    const saved = localStorage.getItem(FONT_KEY);
    if (saved === 'sm' || saved === 'md' || saved === 'lg' || saved === 'xl') return saved;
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

export function getSavedReadingFont(): ReadingFontKey {
  try {
    const saved = localStorage.getItem(READING_FONT_KEY);
    if (saved === 'modern' || saved === 'naskh') return saved;
  } catch {
    // ignore
  }
  return 'naskh';
}

export function applyReadingFont(font: ReadingFontKey) {
  const root = document.documentElement;
  root.dataset.readingFont = font;
  root.style.setProperty('--font-reading', READING_FONT_STACK[font]);
  try {
    localStorage.setItem(READING_FONT_KEY, font);
  } catch {
    // ignore
  }
}

export function getSavedShowTashkeel(): boolean {
  try {
    const raw = localStorage.getItem(TASHKEEL_KEY);
    if (raw === '0') return false;
  } catch {
    // ignore
  }
  return true;
}

export function saveShowTashkeel(show: boolean): void {
  try {
    localStorage.setItem(TASHKEEL_KEY, show ? '1' : '0');
  } catch {
    // ignore
  }
}

export function getSavedTeacherMode(): boolean {
  try {
    return localStorage.getItem(TEACHER_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveTeacherMode(enabled: boolean): void {
  try {
    localStorage.setItem(TEACHER_MODE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}
