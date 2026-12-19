import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

function sanitizeFilename(raw: string, ext: string): string {
  const base = raw
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .trim();
  const safe = base || 'export';
  return safe.toLowerCase().endsWith(ext) ? safe : `${safe}${ext}`;
}

/**
 * Export Arabic UTF-8 BOM CSV files compatible with Microsoft Excel.
 * - Web: standard Blob download.
 * - Android Capacitor: writes UTF-8 BOM CSV into Directory.Cache via Filesystem and opens Share.share immediately.
 */
export async function downloadCsvUtf8Bom(
  filename: string,
  headers: string[],
  rows: (string | number | null | undefined)[][]
): Promise<void> {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const csv = '\uFEFF' + lines.join('\r\n');
  const safeName = sanitizeFilename(filename, '.csv');

  if (Capacitor.isNativePlatform()) {
    const written = await Filesystem.writeFile({
      path: safeName,
      data: csv,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    const fileUri =
      written.uri ||
      (await Filesystem.getUri({ path: safeName, directory: Directory.Cache })).uri;

    await Share.share({
      title: safeName,
      text: `ملف Excel (${safeName}) — أكاديمية ابن مسعود للعلوم الشرعية`,
      url: fileUri,
      dialogTitle: 'حفظ أو مشاركة ملف Excel (CSV)',
    });
    return;
  }

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
