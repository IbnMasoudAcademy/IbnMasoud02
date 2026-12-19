import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHtmlFilename(raw: string): string {
  const base = raw
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .trim();
  const safe = base || 'document';
  return safe.toLowerCase().endsWith('.html') ? safe : `${safe}.html`;
}

/**
 * Wraps print content in a self-contained Arabic RTL HTML document with standard hex CSS
 * (avoiding oklch/html2canvas pitfalls) so Android prints or saves cleanly to PDF via Share.
 */
function wrapPrintableHtml(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      background: #FAFBF9;
      color: #13201A;
      font-family: "IBM Plex Sans Arabic", "Noto Sans Arabic", Tahoma, Arial, sans-serif;
      font-size: 14px;
      line-height: 1.7;
      direction: rtl;
    }
    .sheet {
      max-width: 820px;
      margin: 0 auto;
      background: #FFFFFF;
      border: 2px solid #0F5132;
      border-radius: 16px;
      padding: 24px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      border-bottom: 1px solid #D6E1DB;
      padding-bottom: 14px;
      margin-bottom: 18px;
    }
    .brand-title {
      font-size: 18px;
      font-weight: 700;
      color: #0F5132;
      margin: 0;
    }
    .brand-sub {
      font-size: 12px;
      color: #43544B;
      margin: 2px 0 0;
    }
    .meta {
      text-align: left;
      font-size: 12px;
      color: #43544B;
    }
    .hero-center {
      text-align: center;
      padding: 8px 0 16px;
    }
    .student-name {
      font-size: 22px;
      font-weight: 800;
      color: #0F5132;
      margin: 4px 0;
    }
    .gold-label {
      color: #7A5600;
      font-weight: 700;
      font-size: 13px;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin: 16px 0 20px;
      text-align: center;
    }
    .kpi {
      background: #F1F6F3;
      border-radius: 12px;
      padding: 12px 8px;
    }
    .kpi-val {
      font-size: 20px;
      font-weight: 800;
      color: #0F5132;
    }
    .kpi-lbl {
      font-size: 11px;
      color: #43544B;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 12px;
      font-size: 13px;
    }
    thead {
      background: #0F5132;
      color: #FFFFFF;
    }
    th, td {
      border: 1px solid #D6E1DB;
      padding: 8px 10px;
      text-align: right;
    }
    th.center, td.center {
      text-align: center;
    }
    tbody tr:nth-child(even) {
      background: #F8FBF9;
    }
    .ltr {
      direction: ltr;
      unicode-bidi: isolate;
      font-variant-numeric: tabular-nums;
    }
    .footer {
      display: flex;
      justify-content: space-between;
      margin-top: 24px;
      padding-top: 14px;
      border-top: 1px solid #D6E1DB;
      font-size: 12px;
      color: #43544B;
    }
    .print-tip {
      margin: 14px auto 0;
      max-width: 820px;
      text-align: center;
      font-size: 12px;
      color: #43544B;
    }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .sheet { border-width: 1.5px; }
      .print-tip { display: none; }
    }
  </style>
</head>
<body>
  ${bodyHtml}
  <p class="print-tip">للحفظ كـ PDF أو الطباعة: افتح قائمة المتصفح (⋮) ثم اختر «مشاركة ← طباعة» أو «حفظ كملف PDF».</p>
</body>
</html>`;
}

/**
 * Web: invokes `window.print()`.
 * Android Capacitor: writes a standalone RTL print-ready HTML document to Directory.Cache
 * and shares it immediately via Share.share for printing or saving as PDF without silent failure.
 */
export async function printOrShareHtmlDocument(options: {
  filename: string;
  title: string;
  bodyHtml: string;
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    window.print();
    return;
  }

  const html = wrapPrintableHtml(options.title, options.bodyHtml);
  const safeName = sanitizeHtmlFilename(options.filename);
  const written = await Filesystem.writeFile({
    path: safeName,
    data: html,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
  });
  const fileUri =
    written.uri ||
    (await Filesystem.getUri({ path: safeName, directory: Directory.Cache })).uri;

  await Share.share({
    title: options.title,
    text: `${options.title} — جاهز للطباعة أو الحفظ كـ PDF`,
    url: fileUri,
    dialogTitle: 'طباعة أو حفظ كملف PDF',
  });
}

export function buildCertificatePrintBody(params: {
  studentName: string;
  seat: number | string;
  classNameAr: string;
  dateStr: string;
  attendancePct: number;
  masteryPct: number;
  completedCount: number;
  rows: { label: string; scoreText: string; pctText: string }[];
}): string {
  const rowsHtml = params.rows.length
    ? `<table>
        <thead>
          <tr>
            <th>التقييم / الامتحان</th>
            <th class="center">الدرجة</th>
            <th class="center">النسبة</th>
          </tr>
        </thead>
        <tbody>
          ${params.rows
            .map(
              (r) => `<tr>
                <td>${escapeHtml(r.label)}</td>
                <td class="center"><span class="ltr">${escapeHtml(r.scoreText)}</span></td>
                <td class="center"><strong><span class="ltr">${escapeHtml(r.pctText)}</span></strong></td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>`
    : '';

  return `<div class="sheet">
    <div class="header">
      <div>
        <h1 class="brand-title">أكاديمية ابن مسعود للعلوم الشرعية</h1>
        <p class="brand-sub">كشف الدرجات وشهادة إتمام المقرر الدراسي</p>
      </div>
      <div class="meta">
        <div>التاريخ: ${escapeHtml(params.dateStr)}</div>
        <div>رقم الجلوس: <strong class="ltr">${escapeHtml(params.seat)}</strong></div>
      </div>
    </div>

    <div class="hero-center">
      <div class="brand-sub">تشهد إدارة أكاديمية ابن مسعود للعلوم الشرعية بأن الطالب/ـة:</div>
      <div class="student-name">${escapeHtml(params.studentName)}</div>
      <div class="gold-label">${escapeHtml(params.classNameAr)}</div>
    </div>

    <div class="kpis">
      <div class="kpi">
        <div class="kpi-val ltr">${escapeHtml(params.attendancePct)}%</div>
        <div class="kpi-lbl">نسبة الحضور</div>
      </div>
      <div class="kpi">
        <div class="kpi-val ltr">${escapeHtml(params.masteryPct)}%</div>
        <div class="kpi-lbl">الإتقان التراكمي</div>
      </div>
      <div class="kpi">
        <div class="kpi-val ltr">${escapeHtml(params.completedCount)}</div>
        <div class="kpi-lbl">الاختبارات المنجزة</div>
      </div>
    </div>

    ${rowsHtml}

    <div class="footer">
      <span>إدارة أكاديمية ابن مسعود للعلوم الشرعية</span>
      <span>توقيع المشرف العام: __________________</span>
    </div>
  </div>`;
}

export function buildTableReportPrintBody(params: {
  reportTitle: string;
  subtitle: string;
  dateStr: string;
  headers: string[];
  rows: (string | number)[][];
}): string {
  return `<div class="sheet">
    <div class="header">
      <div>
        <h1 class="brand-title">أكاديمية ابن مسعود للعلوم الشرعية</h1>
        <p class="brand-sub">${escapeHtml(params.reportTitle)} — ${escapeHtml(params.subtitle)}</p>
      </div>
      <div class="meta">
        <div>تاريخ التقرير: <span class="ltr">${escapeHtml(params.dateStr)}</span></div>
      </div>
    </div>
    <table>
      <thead>
        <tr>
          ${params.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}
        </tr>
      </thead>
      <tbody>
        ${
          params.rows.length
            ? params.rows
                .map(
                  (row) =>
                    `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
                )
                .join('')
            : `<tr><td colspan="${params.headers.length}" class="center">لا توجد بيانات مسجّلة حالياً</td></tr>`
        }
      </tbody>
    </table>
    <div class="footer">
      <span>إدارة أكاديمية ابن مسعود للعلوم الشرعية</span>
      <span>إجمالي السجلات: <strong class="ltr">${params.rows.length}</strong></span>
    </div>
  </div>`;
}
