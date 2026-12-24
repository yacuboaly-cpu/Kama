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

const SUPABASE_OBJECT_PATH_PATTERN = /^(cover|chapter|pdf|avatar|banner|asset)\/[a-f0-9-]+\.(jpg|png|webp|pdf)$/i;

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
  ? (JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8')) as { projectId?: string })
  : {};

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

interface AuthenticatedRequest extends Request {
  authUser?: {
    uid: string;
    email: string;
    emailVerified: boolean;
    isSuperAdmin: boolean;
  };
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
    res.json({
      maxImageSizeMb: currentLimits.maxImageSizeMb,
      maxPdfSizeMb: currentLimits.maxPdfSizeMb,
      storage: getSupabaseStorageConfig() ? 'supabase' : 'local',
    });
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
      const supabaseCfg = getSupabaseStorageConfig();
      const supabasePublicPrefix = supabaseCfg
        ? `${supabaseCfg.url}/storage/v1/object/public/${encodeURIComponent(supabaseCfg.bucket)}/`
        : '';

      let removed = 0;
      const supabasePaths: string[] = [];

      for (const rawUrl of urls.slice(0, 100)) {
        if (typeof rawUrl !== 'string') continue;

        if (rawUrl.startsWith('/uploads/')) {
          const baseName = rawUrl.slice('/uploads/'.length);
          if (!/^[a-z]+_[a-f0-9-]+\.(jpg|png|webp|pdf)$/i.test(baseName)) continue;
          const target = path.resolve(UPLOADS_DIR, baseName);
          if (target.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(target)) {
            fs.unlinkSync(target);
            removed += 1;
          }
          continue;
        }

        if (supabasePublicPrefix && rawUrl.startsWith(supabasePublicPrefix)) {
          const relPath = rawUrl.slice(supabasePublicPrefix.length).split('?')[0];
          if (SUPABASE_OBJECT_PATH_PATTERN.test(relPath)) {
            supabasePaths.push(relPath);
          }
        }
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
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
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
