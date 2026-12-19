export const MAX_PDF_BYTES = 5 * 1024 * 1024; // 5 MB strict client & storage limit for PDFs

export type UploadValidationResult =
  | { ok: true; kind: 'pdf' | 'image' }
  | { ok: false; error: string };

/**
 * Validates uploaded files before compression / Supabase Storage upload:
 * - Rejects any PDF larger than 5 MB with a clear Arabic error message.
 * - Accepts images (subsequently compressed to <= 1280px and <= 300 KB).
 * - Rejects unsupported file types cleanly.
 */
export function validateUploadFile(file: { name: string; type: string; size: number }): UploadValidationResult {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (isPdf) {
    if (file.size > MAX_PDF_BYTES) {
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      return {
        ok: false,
        error: `حجم ملف الـ PDF (${mb} ميجابايت) يتجاوز الحد الأقصى المسموح به وهو 5 ميجابايت — يرجى ضغط الملف ثم إعادة المحاولة.`,
      };
    }
    return { ok: true, kind: 'pdf' };
  }

  const isImage =
    file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|heic)$/i.test(file.name);
  if (isImage) {
    return { ok: true, kind: 'image' };
  }

  return {
    ok: false,
    error: 'نوع الملف غير مدعوم — يُسمح برفع الصور أو ملفات PDF (بحد أقصى 5 ميجابايت) فقط.',
  };
}

/**
 * Client-side image compression before uploading to Supabase Storage
 * Enforces max dimension <= 1280px and target size <= 300KB (JPEG).
 */
export async function compressImageFile(
  file: File,
  maxDim = 1280,
  maxBytes = 300 * 1024
): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;
  if (file.size <= maxBytes && file.type === 'image/jpeg') return file;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    const url = URL.createObjectURL(file);
    el.onload = () => {
      URL.revokeObjectURL(url);
      resolve(el);
    };
    el.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    el.src = url;
  });

  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    if (width >= height) {
      height = Math.round((height * maxDim) / width);
      width = maxDim;
    } else {
      width = Math.round((width * maxDim) / height);
      height = maxDim;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.82;
  let blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
  while (blob && blob.size > maxBytes && quality > 0.35) {
    quality -= 0.12;
    blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality));
  }

  return blob || file;
}
