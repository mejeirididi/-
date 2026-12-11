import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import type { ConversionStats, MediaItem, MediaType } from './src/types.ts';

interface StoredMediaItem extends MediaItem {
  storedFilename: string;
  converterId: string;
}

interface StoreData {
  uniqueConverters: string[];
  items: StoredMediaItem[];
}

const PORT = 3000;
const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB
const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

const ALLOWED_MIME_TYPES: Record<string, { ext: string; mediaType: MediaType }> = {
  'image/jpeg': { ext: '.jpg', mediaType: 'image' },
  'image/jpg': { ext: '.jpg', mediaType: 'image' },
  'image/png': { ext: '.png', mediaType: 'image' },
  'image/webp': { ext: '.webp', mediaType: 'image' },
  'image/gif': { ext: '.gif', mediaType: 'image' },
  'video/mp4': { ext: '.mp4', mediaType: 'video' },
  'video/webm': { ext: '.webm', mediaType: 'video' },
  'video/quicktime': { ext: '.mov', mediaType: 'video' },
};

const ID_PATTERN = /^[a-zA-Z0-9_-]{4,24}$/;
const CONVERTER_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

function loadStore(): StoreData {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      return {
        uniqueConverters: Array.isArray(parsed.uniqueConverters) ? parsed.uniqueConverters : [],
        items: Array.isArray(parsed.items) ? parsed.items : [],
      };
    }
  } catch {
    // Fallback to empty store if store.json is unreadable
  }
  return { uniqueConverters: [], items: [] };
}

let store: StoreData = loadStore();
let writeChain: Promise<void> = Promise.resolve();

function persistStore(): Promise<void> {
  const snapshot = JSON.stringify(store, null, 2);
  writeChain = writeChain.then(async () => {
    const tmpPath = `${STORE_PATH}.tmp`;
    await fs.promises.writeFile(tmpPath, snapshot, 'utf-8');
    await fs.promises.rename(tmpPath, STORE_PATH);
  });
  return writeChain;
}

function computeStats(): ConversionStats {
  let totalImages = 0;
  let totalVideos = 0;
  let totalViews = 0;

  for (const item of store.items) {
    if (item.mediaType === 'image') totalImages += 1;
    else if (item.mediaType === 'video') totalVideos += 1;
    totalViews += item.views;
  }

  return {
    totalPeople: store.uniqueConverters.length,
    totalLinks: store.items.length,
    totalImages,
    totalVideos,
    totalViews,
  };
}

function toPublicItem(item: StoredMediaItem): MediaItem {
  return {
    id: item.id,
    originalName: item.originalName,
    mimeType: item.mimeType,
    mediaType: item.mediaType,
    size: item.size,
    createdAt: item.createdAt,
    views: item.views,
  };
}

function resolveUploadPath(filename: string): string | null {
  const resolved = path.resolve(UPLOAD_DIR, filename);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function sanitizeOriginalName(name: string): string {
  const cleaned = path.basename(name).replace(/[\r\n\t\0<>:"/\\|?*]/g, '_').trim();
  if (!cleaned) return 'media-file';
  return cleaned.slice(0, 120);
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (Object.prototype.hasOwnProperty.call(ALLOWED_MIME_TYPES, file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('UNSUPPORTED_FILE_TYPE'));
    }
  },
});

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  // Live conversion stats
  app.get('/api/stats', (_req: Request, res: Response) => {
    res.json(computeStats());
  });

  // Get links converted by the current browser client + global stats
  app.get('/api/links', (req: Request, res: Response) => {
    const rawConverterId = req.header('x-converter-id') ?? '';
    const converterId = CONVERTER_ID_PATTERN.test(rawConverterId) ? rawConverterId : '';

    const items = converterId
      ? store.items
          .filter((item) => item.converterId === converterId)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .map(toPublicItem)
      : [];

    res.json({
      items,
      stats: computeStats(),
    });
  });

  // Upload image or video and convert to a shareable link
  app.post('/api/upload', (req: Request, res: Response) => {
    upload.single('file')(req, res, async (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({ error: 'ไฟล์มีขนาดใหญ่เกิน 50 MB กรุณาเลือกไฟล์ที่เล็กลง' });
          return;
        }
        if (err instanceof Error && err.message === 'UNSUPPORTED_FILE_TYPE') {
          res.status(400).json({ error: 'รองรับเฉพาะไฟล์ภาพ (JPG, PNG, WEBP, GIF) และวิดีโอ (MP4, WEBM, MOV)' });
          return;
        }
        res.status(400).json({ error: 'ไม่สามารถอัปโหลดไฟล์ได้ กรุณาลองใหม่อีกครั้ง' });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: 'กรุณาเลือกไฟล์ภาพหรือวิดีโอก่อนสร้างลิงค์' });
        return;
      }

      const typeInfo = ALLOWED_MIME_TYPES[req.file.mimetype];
      if (!typeInfo) {
        res.status(400).json({ error: 'ชนิดไฟล์ไม่รองรับ' });
        return;
      }

      const rawConverterId = req.header('x-converter-id') ?? '';
      const converterId = CONVERTER_ID_PATTERN.test(rawConverterId)
        ? rawConverterId
        : crypto.randomBytes(12).toString('base64url');

      let id = crypto.randomBytes(5).toString('base64url');
      while (store.items.some((item) => item.id === id)) {
        id = crypto.randomBytes(5).toString('base64url');
      }

      const storedFilename = `${id}${typeInfo.ext}`;
      const targetPath = resolveUploadPath(storedFilename);
      if (!targetPath) {
        res.status(500).json({ error: 'ไม่สามารถบันทึกไฟล์ได้' });
        return;
      }

      try {
        await fs.promises.writeFile(targetPath, req.file.buffer);
        const originalName = sanitizeOriginalName(req.file.originalname);

        const newItem: StoredMediaItem = {
          id,
          originalName,
          storedFilename,
          mimeType: req.file.mimetype,
          mediaType: typeInfo.mediaType,
          size: req.file.size,
          converterId,
          createdAt: new Date().toISOString(),
          views: 0,
        };

        store.items.push(newItem);
        if (!store.uniqueConverters.includes(converterId)) {
          store.uniqueConverters.push(converterId);
        }

        await persistStore();

        res.status(201).json({
          item: toPublicItem(newItem),
          stats: computeStats(),
        });
      } catch {
        res.status(500).json({ error: 'เกิดข้อผิดพลาดในการบันทึกไฟล์' });
      }
    });
  });

  // Get single media metadata (optional ?track=1 increments view counter)
  app.get('/api/media/:id', async (req: Request, res: Response) => {
    const id = req.params.id ?? '';
    if (!ID_PATTERN.test(id)) {
      res.status(404).json({ error: 'ไม่พบลิงค์นี้ในระบบ' });
      return;
    }

    const item = store.items.find((entry) => entry.id === id);
    if (!item) {
      res.status(404).json({ error: 'ไม่พบลิงค์นี้หรือไฟล์ถูกลบไปแล้ว' });
      return;
    }

    if (req.query.track === '1') {
      item.views += 1;
      await persistStore();
    }

    res.json({
      item: toPublicItem(item),
      stats: computeStats(),
    });
  });

  // Delete a link owned by the requesting converterId
  app.delete('/api/media/:id', async (req: Request, res: Response) => {
    const id = req.params.id ?? '';
    const rawConverterId = req.header('x-converter-id') ?? '';
    if (!ID_PATTERN.test(id) || !CONVERTER_ID_PATTERN.test(rawConverterId)) {
      res.status(403).json({ error: 'ไม่มีสิทธิ์ลบลิงค์นี้' });
      return;
    }

    const index = store.items.findIndex((entry) => entry.id === id);
    if (index === -1) {
      res.status(404).json({ error: 'ไม่พบลิงค์นี้' });
      return;
    }

    const target = store.items[index];
    if (target.converterId !== rawConverterId) {
      res.status(403).json({ error: 'คุณสามารถลบได้เฉพาะลิงค์ที่สร้างจากอุปกรณ์นี้เท่านั้น' });
      return;
    }

    const filePath = resolveUploadPath(target.storedFilename);
    if (filePath && fs.existsSync(filePath)) {
      try {
        await fs.promises.unlink(filePath);
      } catch {
        // Ignore unlink errors if already removed
      }
    }

    store.items.splice(index, 1);
    await persistStore();

    res.json({
      ok: true,
      stats: computeStats(),
    });
  });

  // Direct media endpoint (supports HTTP range requests for video seeking)
  app.get('/raw/:id', (req: Request, res: Response) => {
    const id = req.params.id ?? '';
    if (!ID_PATTERN.test(id)) {
      res.status(404).send('Not Found');
      return;
    }

    const item = store.items.find((entry) => entry.id === id);
    if (!item) {
      res.status(404).send('Not Found');
      return;
    }

    const filePath = resolveUploadPath(item.storedFilename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).send('Not Found');
      return;
    }

    res.setHeader('Content-Type', item.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');

    if (req.query.download === '1') {
      const safeDownloadName = item.originalName.replace(/[^\w.\-() ]+/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    }

    res.sendFile(filePath);
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response, next: NextFunction) => {
      if (_req.path.startsWith('/api/') || _req.path.startsWith('/raw/')) {
        next();
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Maieverything-แปลงลิงค์ server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
