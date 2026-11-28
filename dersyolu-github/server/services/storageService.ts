import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.ppt',
  '.pptx',
  '.doc',
  '.docx',
  '.mp4',
]);

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'video/mp4',
  'application/octet-stream',
]);

export function getUploadDirectory(): string {
  const configured = process.env.UPLOAD_DIR?.trim() || './uploads';
  const resolved = path.resolve(process.cwd(), configured);
  if (!fs.existsSync(resolved)) {
    fs.mkdirSync(resolved, { recursive: true });
  }
  return resolved;
}

export function getMaxUploadMb(): number {
  const parsed = Number(process.env.MAX_UPLOAD_MB || '15');
  return Number.isFinite(parsed) && parsed > 0 && parsed <= 100 ? parsed : 15;
}

export function getStorageServiceStatus() {
  const provider = (process.env.STORAGE_PROVIDER || 'local').trim().toLowerCase();
  const maxMb = getMaxUploadMb();
  if (provider === 'webhook') {
    const hasUrl = Boolean(process.env.STORAGE_WEBHOOK_URL?.trim());
    return {
      provider: 'webhook',
      configured: hasUrl,
      maxUploadMb: maxMb,
      detail: hasUrl
        ? 'Xarici fayl saxlama webhook ünvanı aktivdir.'
        : 'STORAGE_WEBHOOK_URL təyin edilməyib.',
    };
  }
  return {
    provider: 'local',
    configured: true,
    maxUploadMb: maxMb,
    detail: `Fayllar serverdə təhlükəsiz şəkildə saxlanılır (maks. ${maxMb} MB).`,
  };
}

export function resolveSafeStoredFile(filename: string): string | null {
  const baseDir = getUploadDirectory();
  const cleanName = path.basename(filename);
  if (!cleanName || cleanName !== filename || cleanName.includes('..')) {
    return null;
  }
  const resolvedPath = path.resolve(baseDir, cleanName);
  if (!resolvedPath.startsWith(baseDir + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolvedPath)) {
    return null;
  }
  return resolvedPath;
}

export function createUploadMiddleware() {
  const uploadDir = getUploadDirectory();
  const maxBytes = getMaxUploadMb() * 1024 * 1024;

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, uploadDir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '';
      const storedName = `${crypto.randomUUID()}${safeExt}`;
      cb(null, storedName);
    },
  });

  return multer({
    storage,
    limits: { fileSize: maxBytes },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        cb(
          new Error(
            'Bu fayl formatı dəstəklənmir. İcazə verilən formatlar: PDF, PNG, JPG, WEBP, PPT/PPTX, DOC/DOCX, MP4.'
          )
        );
        return;
      }
      if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
        cb(new Error('Faylın MIME növü təhlükəsizlik tələblərinə uyğun deyil.'));
        return;
      }
      cb(null, true);
    },
  });
}

export async function forwardFileToWebhookIfEnabled(
  localFilePath: string,
  originalName: string,
  mimeType: string
): Promise<{ externalUrl?: string; error?: string }> {
  const provider = (process.env.STORAGE_PROVIDER || 'local').trim().toLowerCase();
  if (provider !== 'webhook') {
    return {};
  }
  const webhookUrl = process.env.STORAGE_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    return { error: 'STORAGE_WEBHOOK_URL mühit dəyişəni təyin edilməyib.' };
  }

  try {
    const parsed = new URL(webhookUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { error: 'STORAGE_WEBHOOK_URL yalnız HTTP/HTTPS protokolunu dəstəkləyir.' };
    }
    const fileBuffer = fs.readFileSync(localFilePath);
    const form = new FormData();
    form.append('file', new Blob([fileBuffer], { type: mimeType }), originalName);

    const token = process.env.STORAGE_WEBHOOK_TOKEN?.trim();
    const res = await fetch(parsed.toString(), {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: form,
    });
    if (!res.ok) {
      return { error: `Xarici fayl xidməti xətası (${res.status}).` };
    }
    const data = (await res.json()) as { url?: string };
    return { externalUrl: data.url };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Fayl ötürmə xətası';
    return { error: `Fayl xarici saxlanca göndərilə bilmədi: ${message}` };
  }
}
