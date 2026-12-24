import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import blueprint from '../../firebase-blueprint.json';
import { auth } from './firebase';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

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
  if (file.size > maxMb * 1024 * 1024) {
    throw new Error(`A imagem excede o limite configurado de ${maxMb} MB.`);
  }

  const authHeader = await getBearerHeader();
  const buffer = await file.arrayBuffer();
  const res = await fetch('/api/upload', {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      'Content-Type': file.type,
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

  // Verify PDF magic header and exact page count using pdfjs-dist
  let pageCount = 1;
  try {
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

export async function deleteUploadedAssets(urls: string[]): Promise<void> {
  const removableUrls = urls.filter(
    (u) =>
      typeof u === 'string' &&
      (u.startsWith('/uploads/') ||
        (u.startsWith('https://') && u.includes('/storage/v1/object/public/'))),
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
