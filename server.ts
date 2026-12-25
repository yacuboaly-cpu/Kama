import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const PORT = Number(process.env.PORT) || 3000;
const MIN_UPLOAD_BYTES = 64;
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const LIMITS_FILE = path.join(UPLOADS_DIR, '.platform-limits.json');
const SUPER_ADMIN_EMAIL = (process.env.SUPER_ADMIN_EMAIL || 'yacuboaly@gmail.com').trim().toLowerCase();

function getSupabaseStorageConfig(): { url: string; serviceRoleKey: string; bucket: string } | null {
  const rawUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = (process.env.SUPABASE_STORAGE_BUCKET || 'koma-media').trim();

  if (!rawUrl || !serviceRoleKey || !bucket) return null;
  if (!/^[a-z0-9._-]+$/i.test(bucket)) return null;

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.hostname.endsWith('.supabase.co') && !parsed.hostname.endsWith('.supabase.in')) {
      return null;
    }
    return { url: `${parsed.protocol}//${parsed.host}`, serviceRoleKey, bucket };
  } catch {
    return null;
  }
}

const MEDIA_OBJECT_PATH_PATTERN = /^(cover|chapter|pdf|avatar|banner|asset)\/[a-f0-9-]+\.(jpg|png|webp|pdf)$/i;

interface R2StorageConfig {
  accountId: string;
  endpointHost: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicUrl: string;
}

function getR2StorageConfig(): R2StorageConfig | null {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucket = (process.env.R2_BUCKET || '').trim();
  const rawPublicUrl = (process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');

  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !rawPublicUrl) return null;
  if (!/^[a-f0-9]{16,64}$/i.test(accountId)) return null;
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/i.test(bucket)) return null;

  try {
    const parsed = new URL(rawPublicUrl);
    if (parsed.protocol !== 'https:') return null;
    const cleanBase = `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}`;
    return {
      accountId,
      endpointHost: `${accountId}.r2.cloudflarestorage.com`,
      accessKeyId,
      secretAccessKey,
      bucket,
      publicUrl: cleanBase,
    };
  } catch {
    return null;
  }
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function signR2Request(params: {
  cfg: R2StorageConfig;
  method: 'PUT' | 'DELETE';
  objectPath: string;
  payloadHash: string;
  contentType?: string;
  cacheControl?: string;
}): { url: string; headers: Record<string, string> } {
  const { cfg, method, objectPath, payloadHash, contentType, cacheControl } = params;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';

  const encodedBucket = encodeURIComponent(cfg.bucket);
  const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
  const canonicalUri = `/${encodedBucket}/${encodedPath}`;

  const headersToSign: Record<string, string> = {
    host: cfg.endpointHost,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) headersToSign['content-type'] = contentType;
  if (cacheControl) headersToSign['cache-control'] = cacheControl;

  const sortedKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headersToSign[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = hmacSha256(kSigning, stringToSign).toString('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    Authorization: authorization,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) headers['Content-Type'] = contentType;
  if (cacheControl) headers['Cache-Control'] = cacheControl;

  return {
    url: `https://${cfg.endpointHost}${canonicalUri}`,
    headers,
  };
}

async function uploadToR2Storage(
  cfg: R2StorageConfig,
  objectPath: string,
  buf: Buffer,
  contentType: string,
): Promise<string> {
  const payloadHash = sha256Hex(buf);
  const signed = signR2Request({
    cfg,
    method: 'PUT',
    objectPath,
    payloadHash,
    contentType,
    cacheControl: 'public, max-age=31536000, immutable',
  });

  const response = await fetch(signed.url, {
    method: 'PUT',
    headers: signed.headers,
    body: new Uint8Array(buf),
    signal: AbortSignal.timeout(60000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    console.error('Cloudflare R2 upload error:', response.status, errText.slice(0, 300));
    throw new Error(`Falha ao gravar arquivo no Cloudflare R2 (${response.status}).`);
  }

  return `${cfg.publicUrl}/${objectPath}`;
}

async function deleteFromR2Storage(cfg: R2StorageConfig, objectPaths: string[]): Promise<number> {
  if (objectPaths.length === 0) return 0;
  const emptyHash = sha256Hex('');
  const results = await Promise.allSettled(
    objectPaths.map(async (objectPath) => {
      const signed = signR2Request({
        cfg,
        method: 'DELETE',
        objectPath,
        payloadHash: emptyHash,
      });
      const response = await fetch(signed.url, {
        method: 'DELETE',
        headers: signed.headers,
        signal: AbortSignal.timeout(15000),
      });
      return response.ok || response.status === 204;
    }),
  );
  let removed = 0;
  for (const r of results) {
    if (r.status === 'fulfilled' && r.value) removed += 1;
  }
  return removed;
}

function buildSupabaseAuthHeaders(serviceRoleKey: string): Record<string, string> {
  // Legacy service_role keys are JWTs (start with "eyJ") and accept Bearer auth.
  // Newer Supabase secret keys (sb_secret_...) authenticate strictly via the apikey header.
  if (serviceRoleKey.startsWith('sb_secret_')) {
    return { apikey: serviceRoleKey };
  }
  return {
    Authorization: `Bearer ${serviceRoleKey}`,
    apikey: serviceRoleKey,
  };
}

async function uploadToSupabaseStorage(
  cfg: { url: string; serviceRoleKey: string; bucket: string },
  objectPath: string,
  buf: Buffer,
  contentType: string,
): Promise<string> {
  const encodedBucket = encodeURIComponent(cfg.bucket);
  const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
  const endpoint = `${cfg.url}/storage/v1/object/${encodedBucket}/${encodedPath}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      ...buildSupabaseAuthHeaders(cfg.serviceRoleKey),
      'Content-Type': contentType,
      'Cache-Control': '31536000',
      'x-upsert': 'false',
    },
    body: new Uint8Array(buf),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    console.error('Supabase Storage upload error:', response.status, errText.slice(0, 300));
    throw new Error(`Falha ao gravar arquivo no armazenamento permanente (${response.status}).`);
  }

  return `${cfg.url}/storage/v1/object/public/${encodedBucket}/${encodedPath}`;
}

async function deleteFromSupabaseStorage(
  cfg: { url: string; serviceRoleKey: string; bucket: string },
  objectPaths: string[],
): Promise<number> {
  if (objectPaths.length === 0) return 0;
  const encodedBucket = encodeURIComponent(cfg.bucket);
  const endpoint = `${cfg.url}/storage/v1/object/${encodedBucket}`;

  const response = await fetch(endpoint, {
    method: 'DELETE',
    headers: {
      ...buildSupabaseAuthHeaders(cfg.serviceRoleKey),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prefixes: objectPaths }),
  });

  if (!response.ok) {
    console.warn('Supabase Storage delete warning:', response.status);
    return 0;
  }
  return objectPaths.length;
}

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

interface UploadLimits {
  maxImageSizeMb: number;
  maxPdfSizeMb: number;
}

function loadLimits(): UploadLimits {
  try {
    if (fs.existsSync(LIMITS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LIMITS_FILE, 'utf8')) as Partial<UploadLimits>;
      return {
        maxImageSizeMb: Math.max(1, Math.min(20, Number(parsed.maxImageSizeMb) || 5)),
        maxPdfSizeMb: Math.max(1, Math.min(100, Number(parsed.maxPdfSizeMb) || 25)),
      };
    }
  } catch {
    // Fallback to defaults
  }
  return { maxImageSizeMb: 5, maxPdfSizeMb: 25 };
}

function saveLimits(limits: UploadLimits): void {
  fs.writeFileSync(LIMITS_FILE, JSON.stringify(limits, null, 2));
}

let currentLimits = loadLimits();

// Initialize Firebase Admin solely for cryptographic ID Token verification (no IAM required)
const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = fs.existsSync(firebaseConfigPath)
  ? (JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    })
  : {};

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const WORK_ID_PATTERN = /^[a-zA-Z0-9_-]{1,120}$/;
const SITEMAP_CACHE_TTL_MS = 5 * 60 * 1000;
const WORK_SEO_CACHE_TTL_MS = 2 * 60 * 1000;

interface SitemapWorkItem {
  id: string;
  lastmod?: string;
}

interface PublicWorkSeo {
  id: string;
  title: string;
  synopsis: string;
  authorName: string;
  coverUrl: string;
  genres: string[];
  format: string;
  ratingAvg: number;
  ratingCount: number;
  updatedAtIso?: string;
}

let sitemapCache: { items: SitemapWorkItem[]; expiresAt: number } | null = null;
const workSeoCache = new Map<string, { data: PublicWorkSeo | null; expiresAt: number }>();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeJsonForHtml(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function getRequestOrigin(req: Request): string {
  const configured = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured && isSafeHttpUrl(configured)) {
    try {
      const parsed = new URL(configured);
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      // Fallback to request headers
    }
  }
  const proto = req.protocol === 'https' ? 'https' : 'http';
  const rawHost = String(req.get('host') || `localhost:${PORT}`).trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : `localhost:${PORT}`;
  return `${proto}://${safeHost}`;
}

function getFirestoreRestBase(): string | null {
  const projectId = firebaseConfig.projectId?.trim();
  if (!projectId) return null;
  const databaseId = firebaseConfig.firestoreDatabaseId?.trim() || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;
}

type FirestoreFieldValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  arrayValue?: { values?: FirestoreFieldValue[] };
};

function fsStr(fields: Record<string, FirestoreFieldValue> | undefined, key: string): string {
  return typeof fields?.[key]?.stringValue === 'string' ? fields[key].stringValue! : '';
}

function fsNum(fields: Record<string, FirestoreFieldValue> | undefined, key: string): number {
  const field = fields?.[key];
  if (typeof field?.doubleValue === 'number' && Number.isFinite(field.doubleValue)) {
    return field.doubleValue;
  }
  if (typeof field?.integerValue === 'string') {
    const parsed = Number(field.integerValue);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function fsStrArray(fields: Record<string, FirestoreFieldValue> | undefined, key: string): string[] {
  const values = fields?.[key]?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  return values.map((v) => v.stringValue).filter((s): s is string => typeof s === 'string' && s.length > 0);
}

function fsIsoDate(fields: Record<string, FirestoreFieldValue> | undefined, key: string): string | undefined {
  const raw = fields?.[key]?.timestampValue;
  if (typeof raw !== 'string') return undefined;
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
}

async function fetchApprovedWorksForSitemap(): Promise<SitemapWorkItem[]> {
  if (sitemapCache && Date.now() < sitemapCache.expiresAt) {
    return sitemapCache.items;
  }

  const base = getFirestoreRestBase();
  if (!base) return [];

  try {
    const response = await fetch(`${base}:runQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'works' }],
          select: {
            fields: [{ fieldPath: 'updatedAt' }, { fieldPath: 'moderationStatus' }],
          },
          where: {
            fieldFilter: {
              field: { fieldPath: 'moderationStatus' },
              op: 'EQUAL',
              value: { stringValue: 'approved' },
            },
          },
          limit: 500,
        },
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      console.warn('Firestore sitemap query failed:', response.status);
      return sitemapCache?.items || [];
    }

    const rows = (await response.json()) as Array<{
      document?: { name?: string; fields?: Record<string, FirestoreFieldValue> };
    }>;

    const items: SitemapWorkItem[] = [];
    for (const row of rows) {
      const docName = row.document?.name || '';
      const id = docName.split('/').pop() || '';
      if (!WORK_ID_PATTERN.test(id)) continue;
      if (fsStr(row.document?.fields, 'moderationStatus') !== 'approved') continue;
      const updatedIso = fsIsoDate(row.document?.fields, 'updatedAt');
      items.push({
        id,
        lastmod: updatedIso ? updatedIso.slice(0, 10) : undefined,
      });
    }

    sitemapCache = { items, expiresAt: Date.now() + SITEMAP_CACHE_TTL_MS };
    return items;
  } catch (err) {
    console.warn('Firestore sitemap query error:', err instanceof Error ? err.message : err);
    return sitemapCache?.items || [];
  }
}

async function fetchApprovedWorkById(workId: string): Promise<PublicWorkSeo | null> {
  if (!WORK_ID_PATTERN.test(workId)) return null;

  const cached = workSeoCache.get(workId);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const base = getFirestoreRestBase();
  if (!base) return null;

  try {
    const response = await fetch(`${base}/works/${encodeURIComponent(workId)}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) {
      workSeoCache.set(workId, { data: null, expiresAt: Date.now() + WORK_SEO_CACHE_TTL_MS });
      return null;
    }

    const doc = (await response.json()) as { fields?: Record<string, FirestoreFieldValue> };
    const fields = doc.fields;
    if (fsStr(fields, 'moderationStatus') !== 'approved') {
      workSeoCache.set(workId, { data: null, expiresAt: Date.now() + WORK_SEO_CACHE_TTL_MS });
      return null;
    }

    const title = fsStr(fields, 'title').trim();
    if (!title) {
      workSeoCache.set(workId, { data: null, expiresAt: Date.now() + WORK_SEO_CACHE_TTL_MS });
      return null;
    }

    const data: PublicWorkSeo = {
      id: workId,
      title,
      synopsis: fsStr(fields, 'synopsis').trim(),
      authorName: fsStr(fields, 'authorName').trim(),
      coverUrl: fsStr(fields, 'coverUrl').trim(),
      genres: fsStrArray(fields, 'genres'),
      format: fsStr(fields, 'format').trim(),
      ratingAvg: fsNum(fields, 'ratingAvg'),
      ratingCount: fsNum(fields, 'ratingCount'),
      updatedAtIso: fsIsoDate(fields, 'updatedAt'),
    };

    if (workSeoCache.size >= 500) {
      const oldestKey = workSeoCache.keys().next().value;
      if (oldestKey) workSeoCache.delete(oldestKey);
    }
    workSeoCache.set(workId, { data, expiresAt: Date.now() + WORK_SEO_CACHE_TTL_MS });
    return data;
  } catch {
    return null;
  }
}

function injectWorkSeoIntoHtml(html: string, work: PublicWorkSeo, origin: string): string {
  const formatLabel = work.format ? work.format.charAt(0).toUpperCase() + work.format.slice(1) : 'Obra';
  const title = `${work.title} — ${formatLabel} | Koma`;
  const rawDesc =
    work.synopsis.replace(/\s+/g, ' ').trim() ||
    `Leia ${work.title} online na Koma. ${formatLabel} de ${work.authorName || 'autor independente'}.`;
  const description = rawDesc.slice(0, 160);
  const canonicalUrl = `${origin}/obra/${encodeURIComponent(work.id)}`;

  let imageUrl = '';
  if (work.coverUrl.startsWith('/')) {
    imageUrl = `${origin}${work.coverUrl}`;
  } else if (isSafeHttpUrl(work.coverUrl)) {
    imageUrl = work.coverUrl;
  }

  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'ComicSeries',
    name: work.title,
    description,
    url: canonicalUrl,
    inLanguage: 'pt-BR',
    ...(imageUrl ? { image: imageUrl } : {}),
    ...(work.genres.length > 0 ? { genre: work.genres } : {}),
    ...(work.authorName ? { author: { '@type': 'Person', name: work.authorName } } : {}),
    ...(work.updatedAtIso ? { dateModified: work.updatedAtIso } : {}),
    ...(work.ratingCount > 0
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: Number(work.ratingAvg.toFixed(1)),
            ratingCount: Math.round(work.ratingCount),
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
  };

  const eTitle = escapeHtml(title);
  const eDesc = escapeHtml(description);
  const eUrl = escapeHtml(canonicalUrl);

  let output = html;
  output = output.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${eTitle}</title>`);
  output = output.replace(
    /<meta\s+name="description"\s+content="[\s\S]*?"\s*\/?>/i,
    () => `<meta name="description" content="${eDesc}" />`,
  );
  output = output.replace(
    /<meta\s+property="og:type"\s+content="[\s\S]*?"\s*\/?>/i,
    () => '<meta property="og:type" content="book" />',
  );
  output = output.replace(
    /<meta\s+property="og:title"\s+content="[\s\S]*?"\s*\/?>/i,
    () => `<meta property="og:title" content="${eTitle}" />`,
  );
  output = output.replace(
    /<meta\s+property="og:description"\s+content="[\s\S]*?"\s*\/?>/i,
    () => `<meta property="og:description" content="${eDesc}" />`,
  );
  output = output.replace(
    /<meta\s+name="twitter:title"\s+content="[\s\S]*?"\s*\/?>/i,
    () => `<meta name="twitter:title" content="${eTitle}" />`,
  );
  output = output.replace(
    /<meta\s+name="twitter:description"\s+content="[\s\S]*?"\s*\/?>/i,
    () => `<meta name="twitter:description" content="${eDesc}" />`,
  );

  const extraHeadTags = [
    `<link rel="canonical" href="${eUrl}" />`,
    `<meta property="og:url" content="${eUrl}" />`,
    ...(imageUrl
      ? [
          `<meta property="og:image" content="${escapeHtml(imageUrl)}" />`,
          `<meta name="twitter:image" content="${escapeHtml(imageUrl)}" />`,
        ]
      : []),
    `<script id="koma-jsonld" type="application/ld+json">${escapeJsonForHtml(jsonLd)}</script>`,
  ].join('\n    ');

  output = output.replace(/<\/head>/i, () => `    ${extraHeadTags}\n  </head>`);
  return output;
}

interface AuthenticatedRequest extends Request {
  authUser?: {
    uid: string;
    email: string;
    emailVerified: boolean;
    isSuperAdmin: boolean;
    idToken: string;
  };
}

async function canUserPublishWithToken(
  authUser: NonNullable<AuthenticatedRequest['authUser']>,
): Promise<boolean> {
  if (authUser.isSuperAdmin) return true;
  const base = getFirestoreRestBase();
  if (!base) return false;
  try {
    const response = await fetch(`${base}/users/${encodeURIComponent(authUser.uid)}`, {
      headers: { Authorization: `Bearer ${authUser.idToken}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return false;
    const doc = (await response.json()) as {
      fields?: Record<string, FirestoreFieldValue & { booleanValue?: boolean }>;
    };
    const role = fsStr(doc.fields, 'role');
    const suspended = Boolean(doc.fields?.suspended?.booleanValue);
    if (suspended) return false;
    return role === 'author' || role === 'admin' || role === 'super_admin';
  } catch {
    return false;
  }
}

async function requireVerifiedUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autenticação obrigatória.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Token de autenticação ausente.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = (decoded.email || '').trim().toLowerCase();
    const emailVerified = Boolean(decoded.email_verified);
    if (!emailVerified) {
      res.status(403).json({ error: 'Verifique seu e-mail antes de realizar esta ação.' });
      return;
    }
    req.authUser = {
      uid: decoded.uid,
      email,
      emailVerified,
      isSuperAdmin: email === SUPER_ADMIN_EMAIL,
      idToken: token,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Sessão inválida ou expirada.' });
  }
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const uploadRateMap = new Map<string, RateBucket>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const bucket = uploadRateMap.get(ip);
  if (!bucket || now > bucket.resetAt) {
    uploadRateMap.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return false;
  }
  if (bucket.count >= 120) {
    return true;
  }
  bucket.count += 1;
  return false;
}

function detectFileType(buf: Buffer): { ext: string; mime: string; kind: 'image' | 'pdf' } | null {
  if (buf.length < 12) return null;

  // PDF: %PDF-
  if (
    buf[0] === 0x25 &&
    buf[1] === 0x50 &&
    buf[2] === 0x44 &&
    buf[3] === 0x46 &&
    buf[4] === 0x2d
  ) {
    return { ext: '.pdf', mime: 'application/pdf', kind: 'pdf' };
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg', kind: 'image' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: '.png', mime: 'image/png', kind: 'image' };
  }

  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: '.webp', mime: 'image/webp', kind: 'image' };
  }

  return null;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'koma-platform' });
  });

  // Backend Super-Admin identification via verified Firebase ID token
  app.get('/api/auth/session-role', requireVerifiedUser, (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser!;
    res.json({
      uid: authUser.uid,
      isSuperAdmin: authUser.isSuperAdmin,
    });
  });

  app.get('/api/config/upload-limits', (_req: Request, res: Response) => {
    const storage = getR2StorageConfig()
      ? 'r2'
      : getSupabaseStorageConfig()
        ? 'supabase'
        : 'local';
    res.json({
      maxImageSizeMb: currentLimits.maxImageSizeMb,
      maxPdfSizeMb: currentLimits.maxPdfSizeMb,
      storage,
    });
  });

  // Same-origin cached public catalog fallback for slow/VPN/tracking-protected browsers
  let publicCatalogCache: { works: Record<string, unknown>[]; expiresAt: number } | null = null;
  app.get('/api/catalog/public', async (_req: Request, res: Response) => {
    if (publicCatalogCache && Date.now() < publicCatalogCache.expiresAt) {
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({ works: publicCatalogCache.works });
      return;
    }
    const base = getFirestoreRestBase();
    if (!base) {
      res.json({ works: [] });
      return;
    }
    try {
      const response = await fetch(`${base}:runQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'works' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'moderationStatus' },
                op: 'EQUAL',
                value: { stringValue: 'approved' },
              },
            },
            limit: 60,
          },
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        res.json({ works: publicCatalogCache?.works || [] });
        return;
      }
      const rows = (await response.json()) as Array<{
        document?: { name?: string; fields?: Record<string, FirestoreFieldValue> };
      }>;
      const works: Record<string, unknown>[] = [];
      for (const row of rows) {
        const docName = row.document?.name || '';
        const id = docName.split('/').pop() || '';
        const fields = row.document?.fields;
        if (!WORK_ID_PATTERN.test(id) || fsStr(fields, 'moderationStatus') !== 'approved') continue;
        works.push({
          id,
          title: fsStr(fields, 'title'),
          authorId: fsStr(fields, 'authorId'),
          authorName: fsStr(fields, 'authorName'),
          synopsis: fsStr(fields, 'synopsis'),
          coverUrl: fsStr(fields, 'coverUrl'),
          ...(fsStr(fields, 'bannerUrl') ? { bannerUrl: fsStr(fields, 'bannerUrl') } : {}),
          format: fsStr(fields, 'format') || 'webtoon',
          genres: fsStrArray(fields, 'genres'),
          ageRating: fsStr(fields, 'ageRating') || 'Livre',
          publicationStatus: fsStr(fields, 'publicationStatus') || 'ongoing',
          moderationStatus: 'approved',
          featured: Boolean(fields?.featured?.booleanValue),
          chaptersCount: fsNum(fields, 'chaptersCount'),
          viewsCount: fsNum(fields, 'viewsCount'),
          favoritesCount: fsNum(fields, 'favoritesCount'),
          ratingSum: fsNum(fields, 'ratingSum'),
          ratingCount: fsNum(fields, 'ratingCount'),
          ratingAvg: fsNum(fields, 'ratingAvg'),
          monetizationTier: fsStr(fields, 'monetizationTier') || 'free',
          coinPricePerChapter: fsNum(fields, 'coinPricePerChapter'),
          createdAt: fsIsoDate(fields, 'createdAt'),
          updatedAt: fsIsoDate(fields, 'updatedAt'),
        });
      }
      publicCatalogCache = { works, expiresAt: Date.now() + 60 * 1000 };
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({ works });
    } catch {
      res.json({ works: publicCatalogCache?.works || [] });
    }
  });

  app.put(
    '/api/admin/upload-limits',
    express.json({ limit: '16kb' }),
    requireVerifiedUser,
    (req: AuthenticatedRequest, res: Response) => {
      if (!req.authUser?.isSuperAdmin) {
        res.status(403).json({ error: 'Apenas o administrador principal pode alterar estes limites.' });
        return;
      }
      const nextImg = Number(req.body?.maxImageSizeMb);
      const nextPdf = Number(req.body?.maxPdfSizeMb);
      if (!Number.isFinite(nextImg) || nextImg < 1 || nextImg > 20) {
        res.status(400).json({ error: 'Limite de imagem inválido (1 a 20 MB).' });
        return;
      }
      if (!Number.isFinite(nextPdf) || nextPdf < 1 || nextPdf > 100) {
        res.status(400).json({ error: 'Limite de PDF inválido (1 a 100 MB).' });
        return;
      }
      currentLimits = {
        maxImageSizeMb: Math.round(nextImg),
        maxPdfSizeMb: Math.round(nextPdf),
      };
      saveLimits(currentLimits);
      res.json(currentLimits);
    },
  );

  // Authenticated binary upload endpoint (JPG, PNG, WEBP, PDF) with magic-byte validation
  app.post(
    '/api/upload',
    requireVerifiedUser,
    express.raw({
      type: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'application/octet-stream'],
      limit: '105mb',
    }),
    async (req: AuthenticatedRequest, res: Response) => {
      const clientIp = req.ip || 'unknown';
      if (isRateLimited(clientIp)) {
        res.status(429).json({ error: 'Limite de envios atingido. Tente novamente em alguns minutos.' });
        return;
      }

      const buf = req.body as Buffer;
      if (!Buffer.isBuffer(buf) || buf.length < MIN_UPLOAD_BYTES) {
        res.status(400).json({ error: 'Arquivo inválido ou vazio.' });
        return;
      }

      const detected = detectFileType(buf);
      if (!detected) {
        res.status(400).json({
          error: 'Formato não suportado. Apenas PDF, JPG, PNG ou WEBP reais são permitidos.',
        });
        return;
      }

      const maxBytes =
        detected.kind === 'pdf'
          ? currentLimits.maxPdfSizeMb * 1024 * 1024
          : currentLimits.maxImageSizeMb * 1024 * 1024;

      if (buf.length > maxBytes) {
        const maxMb =
          detected.kind === 'pdf' ? currentLimits.maxPdfSizeMb : currentLimits.maxImageSizeMb;
        res.status(413).json({
          error: `O arquivo excede o limite configurado de ${maxMb} MB.`,
        });
        return;
      }

      const declaredType = String(req.headers['content-type'] || '').split(';')[0].trim();
      if (declaredType && declaredType !== 'application/octet-stream' && declaredType !== detected.mime) {
        res.status(400).json({
          error: 'O conteúdo real do arquivo não corresponde ao tipo informado.',
        });
        return;
      }

      const rawKind = String(req.headers['x-upload-kind'] || 'asset');
      const safeKind = ['cover', 'chapter', 'pdf', 'avatar', 'banner'].includes(rawKind)
        ? rawKind
        : 'asset';

      if (safeKind !== 'avatar') {
        const allowedToPublish = await canUserPublishWithToken(req.authUser!);
        if (!allowedToPublish) {
          res.status(403).json({
            error:
              'Apenas administradores e autores aprovados pelo administrador podem enviar arquivos de publicação.',
          });
          return;
        }
      }

      const r2Cfg = getR2StorageConfig();
      if (r2Cfg) {
        try {
          const objectPath = `${safeKind}/${crypto.randomUUID()}${detected.ext}`;
          const publicUrl = await uploadToR2Storage(r2Cfg, objectPath, buf, detected.mime);
          res.status(201).json({
            url: publicUrl,
            mimeType: detected.mime,
            fileType: detected.kind,
            sizeBytes: buf.length,
            storage: 'r2',
          });
          return;
        } catch (err) {
          res.status(502).json({
            error: err instanceof Error ? err.message : 'Erro ao enviar arquivo para o Cloudflare R2.',
          });
          return;
        }
      }

      const supabaseCfg = getSupabaseStorageConfig();
      if (supabaseCfg) {
        try {
          const objectPath = `${safeKind}/${crypto.randomUUID()}${detected.ext}`;
          const publicUrl = await uploadToSupabaseStorage(supabaseCfg, objectPath, buf, detected.mime);
          res.status(201).json({
            url: publicUrl,
            mimeType: detected.mime,
            fileType: detected.kind,
            sizeBytes: buf.length,
            storage: 'supabase',
          });
          return;
        } catch (err) {
          res.status(502).json({
            error: err instanceof Error ? err.message : 'Erro ao enviar arquivo para o Supabase Storage.',
          });
          return;
        }
      }

      const filename = `${safeKind}_${crypto.randomUUID()}${detected.ext}`;
      const targetPath = path.resolve(UPLOADS_DIR, filename);

      if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Caminho de arquivo inválido.' });
        return;
      }

      fs.writeFileSync(targetPath, buf);
      res.status(201).json({
        url: `/uploads/${filename}`,
        mimeType: detected.mime,
        fileType: detected.kind,
        sizeBytes: buf.length,
        storage: 'local',
      });
    },
  );

  // Safe file cleanup endpoint when chapters are replaced or deleted
  app.post(
    '/api/upload/delete',
    express.json({ limit: '16kb' }),
    requireVerifiedUser,
    async (req: AuthenticatedRequest, res: Response) => {
      const urls = Array.isArray(req.body?.urls) ? req.body.urls : [];
      const allowedToPublish = await canUserPublishWithToken(req.authUser!);
      const r2Cfg = getR2StorageConfig();
      const r2PublicPrefix = r2Cfg ? `${r2Cfg.publicUrl}/` : '';
      const supabaseCfg = getSupabaseStorageConfig();
      const supabasePublicPrefix = supabaseCfg
        ? `${supabaseCfg.url}/storage/v1/object/public/${encodeURIComponent(supabaseCfg.bucket)}/`
        : '';

      let removed = 0;
      const r2Paths: string[] = [];
      const supabasePaths: string[] = [];

      for (const rawUrl of urls.slice(0, 100)) {
        if (typeof rawUrl !== 'string') continue;

        if (rawUrl.startsWith('/uploads/')) {
          const baseName = rawUrl.slice('/uploads/'.length);
          if (!/^[a-z]+_[a-f0-9-]+\.(jpg|png|webp|pdf)$/i.test(baseName)) continue;
          if (!allowedToPublish && !baseName.startsWith('avatar_')) continue;
          const target = path.resolve(UPLOADS_DIR, baseName);
          if (target.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(target)) {
            fs.unlinkSync(target);
            removed += 1;
          }
          continue;
        }

        if (r2PublicPrefix && rawUrl.startsWith(r2PublicPrefix)) {
          const relPath = rawUrl.slice(r2PublicPrefix.length).split('?')[0];
          if (!allowedToPublish && !relPath.startsWith('avatar/')) continue;
          if (MEDIA_OBJECT_PATH_PATTERN.test(relPath)) {
            r2Paths.push(relPath);
          }
          continue;
        }

        if (supabasePublicPrefix && rawUrl.startsWith(supabasePublicPrefix)) {
          const relPath = rawUrl.slice(supabasePublicPrefix.length).split('?')[0];
          if (!allowedToPublish && !relPath.startsWith('avatar/')) continue;
          if (MEDIA_OBJECT_PATH_PATTERN.test(relPath)) {
            supabasePaths.push(relPath);
          }
        }
      }

      if (r2Cfg && r2Paths.length > 0) {
        removed += await deleteFromR2Storage(r2Cfg, r2Paths);
      }

      if (supabaseCfg && supabasePaths.length > 0) {
        removed += await deleteFromSupabaseStorage(supabaseCfg, supabasePaths);
      }

      res.json({ removed });
    },
  );

  // Serve uploaded images and PDFs safely with strict headers
  app.use(
    '/uploads',
    (_req: Request, res: Response, next: NextFunction) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'");
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      next();
    },
    express.static(UPLOADS_DIR, { fallthrough: false }),
  );

  // Dynamic SEO endpoints (served in both dev and production)
  app.get('/robots.txt', (req: Request, res: Response) => {
    const origin = getRequestOrigin(req);
    const body = [
      'User-agent: *',
      'Allow: /',
      'Allow: /catalogo',
      'Allow: /obra/',
      'Disallow: /admin',
      'Disallow: /autores',
      'Disallow: /perfil',
      'Disallow: /entrar',
      '',
      `Sitemap: ${origin}/sitemap.xml`,
      '',
    ].join('\n');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(body);
  });

  app.get('/sitemap.xml', async (req: Request, res: Response) => {
    const origin = getRequestOrigin(req);
    const works = await fetchApprovedWorksForSitemap();
    const today = new Date().toISOString().slice(0, 10);

    const entries: Array<{ loc: string; lastmod?: string; changefreq: string; priority: string }> = [
      { loc: `${origin}/`, lastmod: today, changefreq: 'daily', priority: '1.0' },
      { loc: `${origin}/catalogo`, lastmod: today, changefreq: 'daily', priority: '0.9' },
      ...works.map((work) => ({
        loc: `${origin}/obra/${encodeURIComponent(work.id)}`,
        lastmod: work.lastmod,
        changefreq: 'weekly',
        priority: '0.8',
      })),
    ];

    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...entries.map((entry) => {
        const lastmodTag = entry.lastmod ? `<lastmod>${escapeXml(entry.lastmod)}</lastmod>` : '';
        return `  <url><loc>${escapeXml(entry.loc)}</loc>${lastmodTag}<changefreq>${entry.changefreq}</changefreq><priority>${entry.priority}</priority></url>`;
      }),
      '</urlset>',
      '',
    ].join('\n');

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(xml);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexPath = path.join(distDir, 'index.html');
    const indexHtmlTemplate = fs.readFileSync(indexPath, 'utf8');

    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      }),
    );
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1h',
      }),
    );

    // Inject dynamic OpenGraph/canonical/JSON-LD tags server-side for crawlers & social previews
    app.get('/obra/:workId', async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      const workId = String(req.params.workId || '');
      const work = await fetchApprovedWorkById(workId);
      if (!work) {
        res.send(indexHtmlTemplate);
        return;
      }
      const origin = getRequestOrigin(req);
      res.send(injectWorkSeoIntoHtml(indexHtmlTemplate, work, origin));
    });

    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(indexHtmlTemplate);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Koma server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
