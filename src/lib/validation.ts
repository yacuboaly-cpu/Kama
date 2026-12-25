import blueprint from '../../firebase-blueprint.json';
import { auth } from './firebase';

export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const SLUG_PATTERN = /^[a-z0-9-]+$/;

export const LIMITS = {
  usernameMin: blueprint.entities.UserProfile.properties.username.minLength ?? 2,
  usernameMax: blueprint.entities.UserProfile.properties.username.maxLength ?? 40,
  bioMax: blueprint.entities.UserProfile.properties.bio.maxLength ?? 500,
  workTitleMax: blueprint.entities.Work.properties.title.maxLength ?? 120,
  authorNameMax: blueprint.entities.Work.properties.authorName.maxLength ?? 60,
  synopsisMax: blueprint.entities.Work.properties.synopsis.maxLength ?? 2000,
  chapterTitleMax: blueprint.entities.Chapter.properties.title.maxLength ?? 120,
  commentMax: blueprint.entities.Comment.properties.content.maxLength ?? 1000,
  reportDetailsMax: blueprint.entities.Report.properties.details.maxLength ?? 500,
  categoryNameMax: blueprint.entities.Category.properties.name.maxLength ?? 50,
  urlMax: 500,
  maxGenresPerWork: 5,
  maxPagesPerChapter: 100,
  maxPdfPages: 500,
} as const;

export function sanitizeText(value: string, maxLength: number): string {
  return value.replace(/\u0000/g, '').trim().slice(0, maxLength);
}

export function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function generateSafeId(prefix = 'id'): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}_${random}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function isAllowedImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > LIMITS.urlMax) return false;
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/src/assets/')) return true;
  if (trimmed.startsWith('comic://')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function getBearerHeader(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Faça login antes de enviar arquivos.');
  }
  const token = await user.getIdToken();
  return `Bearer ${token}`;
}

const IMAGE_PRESETS: Record<
  'cover' | 'chapter' | 'avatar' | 'banner',
  { maxWidth: number; maxHeight: number; quality: number }
> = {
  avatar: { maxWidth: 512, maxHeight: 512, quality: 0.82 },
  cover: { maxWidth: 900, maxHeight: 1350, quality: 0.82 },
  banner: { maxWidth: 1600, maxHeight: 900, quality: 0.82 },
  // Preserve tall vertical webtoon strips while keeping speech bubbles crisp
  chapter: { maxWidth: 1200, maxHeight: 4096, quality: 0.84 },
};

async function loadImageSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function optimizeImageForUpload(
  file: File,
  kind: 'cover' | 'chapter' | 'avatar' | 'banner',
): Promise<{ blob: Blob; mimeType: string }> {
  const fallback = { blob: file, mimeType: file.type };
  if (typeof document === 'undefined') return fallback;

  const preset = IMAGE_PRESETS[kind];
  let loaded: Awaited<ReturnType<typeof loadImageSource>> | null = null;
  let canvas: HTMLCanvasElement | null = null;

  try {
    loaded = await loadImageSource(file);
    const { source, width, height } = loaded;
    if (!width || !height) return fallback;

    const scale = Math.min(1, preset.maxWidth / width, preset.maxHeight / height);
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallback;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, targetW, targetH);

    const webpBlob = await new Promise<Blob | null>((resolve) => {
      canvas!.toBlob((b) => resolve(b), 'image/webp', preset.quality);
    });

    if (!webpBlob || webpBlob.type !== 'image/webp' || webpBlob.size < 64) {
      return fallback;
    }

    // Keep original if it was already smaller and didn't need resizing
    if (scale === 1 && webpBlob.size >= file.size) {
      return fallback;
    }

    return { blob: webpBlob, mimeType: 'image/webp' };
  } catch {
    return fallback;
  } finally {
    if (loaded) loaded.cleanup();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

export async function uploadValidatedImage(
  file: File,
  kind: 'cover' | 'chapter' | 'avatar' | 'banner',
  maxMb = 5,
): Promise<string> {
  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowedMimes.includes(file.type)) {
    throw new Error('Formato inválido. Envie apenas imagens JPG, PNG ou WEBP.');
  }
  if (file.size < 64) {
    throw new Error('Arquivo vazio ou corrompido.');
  }
  // Allow larger source photos to be compressed down while guarding browser memory
  const rawLimitBytes = Math.max(maxMb, 20) * 1024 * 1024;
  if (file.size > rawLimitBytes) {
    throw new Error(`A imagem original é muito grande (máximo ${Math.max(maxMb, 20)} MB antes da compressão).`);
  }

  const optimized = await optimizeImageForUpload(file, kind);
  if (optimized.blob.size > maxMb * 1024 * 1024) {
    throw new Error(`A imagem excede o limite configurado de ${maxMb} MB mesmo após otimização.`);
  }

  const authHeader = await getBearerHeader();
  const buffer = await optimized.blob.arrayBuffer();
  const res = await fetch('/api/upload', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': optimized.mimeType,
      'X-Upload-Kind': kind,
    },
    body: buffer,
  });

  const payload = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !payload.url) {
    throw new Error(payload.error || 'Falha ao enviar a imagem para o servidor.');
  }
  return payload.url;
}

export async function inspectAndUploadPdf(
  file: File,
  maxMb = 25,
): Promise<{ url: string; pageCount: number }> {
  const isPdfType = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdfType) {
    throw new Error('Formato inválido. Envie apenas arquivos PDF.');
  }
  if (file.size < 64) {
    throw new Error('Arquivo PDF vazio ou corrompido.');
  }
  if (file.size > maxMb * 1024 * 1024) {
    throw new Error(`O arquivo PDF excede o limite configurado de ${maxMb} MB.`);
  }

  const buffer = await file.arrayBuffer();

  // Verify PDF magic header and exact page count using dynamically loaded pdfjs-dist
  let pageCount = 1;
  try {
    const [pdfjsLib, workerMod] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
    const loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) });
    const pdfDoc = await loadingTask.promise;
    pageCount = pdfDoc.numPages;
    await loadingTask.destroy();
  } catch {
    throw new Error('Arquivo PDF inválido ou corrompido. Não foi possível ler suas páginas.');
  }

  if (pageCount < 1 || pageCount > LIMITS.maxPdfPages) {
    throw new Error(`O PDF deve ter entre 1 e ${LIMITS.maxPdfPages} páginas.`);
  }

  const authHeader = await getBearerHeader();
  const res = await fetch('/api/upload', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/pdf',
      'X-Upload-Kind': 'pdf',
    },
    body: buffer,
  });

  const payload = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !payload.url) {
    throw new Error(payload.error || 'Falha ao enviar o PDF para o servidor.');
  }

  return { url: payload.url, pageCount };
}

const REMOVABLE_MEDIA_URL_PATTERN = /^https:\/\/[^/]+\/(?:.*\/)?(cover|chapter|pdf|avatar|banner|asset)\/[a-f0-9-]+\.(jpg|png|webp|pdf)(?:\?.*)?$/i;

export async function deleteUploadedAssets(urls: string[]): Promise<void> {
  const removableUrls = urls.filter(
    (u) =>
      typeof u === 'string' &&
      (u.startsWith('/uploads/') || REMOVABLE_MEDIA_URL_PATTERN.test(u)),
  );
  if (removableUrls.length === 0) return;
  try {
    const authHeader = await getBearerHeader();
    await fetch('/api/upload/delete', {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ urls: removableUrls }),
    });
  } catch {
    // Non-blocking cleanup
  }
}
