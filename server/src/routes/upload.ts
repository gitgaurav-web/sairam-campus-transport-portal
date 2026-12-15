import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import jwt from 'jsonwebtoken';
import { authenticate, AuthRequest } from '../middleware/auth';
import { getJwtSecret } from '../utils/jwt';
import { apiMutationRateLimiter } from '../middleware/rateLimiter';
import { prisma } from '../prisma';

const router = Router();

// Legacy uploads directory path (kept for fallback / cleanup on local environments)
export const getUploadDirectory = (): string => {
  const dir = process.env.UPLOADS_DIR ? path.resolve(process.env.UPLOADS_DIR) : path.join(process.cwd(), 'uploads');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
};

// Store in memory temporarily so we can validate magic bytes and persist directly to PostgreSQL/SQLite DB
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (_req, file, cb) => {
    const allowedExts = ['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.doc', '.docx'];
    const allowedMimes = [
      'application/pdf',
      'image/jpeg',
      'image/png',
      'image/jpg',
      'image/webp',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ];

    const ext = path.extname(file.originalname).toLowerCase();
    const isExtAllowed = allowedExts.includes(ext);
    const isMimeAllowed = allowedMimes.includes(file.mimetype.toLowerCase());

    if (isExtAllowed && isMimeAllowed) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only PDF, JPG, PNG, and DOC files are permitted.'));
    }
  },
});

// Security: Verify file signature (magic bytes) directly from uploaded buffer
function verifyBufferSignature(buffer: Buffer, ext: string): boolean {
  try {
    if (!buffer || buffer.length < 4) return false;
    const cleanExt = ext.toLowerCase();

    if (cleanExt === '.pdf') {
      return buffer.slice(0, 4).toString('ascii') === '%PDF';
    }
    if (cleanExt === '.png') {
      return buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
    }
    if (cleanExt === '.jpg' || cleanExt === '.jpeg') {
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    }
    if (cleanExt === '.webp') {
      return (
        buffer.length >= 12 &&
        buffer.slice(0, 4).toString('ascii') === 'RIFF' &&
        buffer.slice(8, 12).toString('ascii') === 'WEBP'
      );
    }
    if (cleanExt === '.docx') {
      return buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
    }
    if (cleanExt === '.doc') {
      return buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
    }

    return false;
  } catch (err) {
    console.error('Error verifying file signature:', err);
    return false;
  }
}

router.post('/', authenticate, apiMutationRateLimiter, upload.single('file'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded.' });
      return;
    }

    const ext = path.extname(req.file.originalname).toLowerCase();
    if (!verifyBufferSignature(req.file.buffer, ext)) {
      res.status(400).json({
        error: 'Invalid file content: The file content does not match its declared document type or signature.',
      });
      return;
    }

    const uploaderId = req.user?.id || 'anon';
    const isAdminVehicleUpload =
      req.query.purpose === 'vehicle' &&
      ['ADMIN', 'SUPER_ADMIN'].includes(req.user?.role || '') &&
      req.file.mimetype.toLowerCase().startsWith('image/');
    const prefix = isAdminVehicleUpload ? 'veh' : 'u';
    const safeFilename = `${prefix}-${uploaderId}-${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;

    // Persist permanently inside DB so Render Free redeploys/restarts never lose uploaded Sanction Letters
    await prisma.uploadedFile.create({
      data: {
        filename: safeFilename,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        size: req.file.size,
        dataBase64: req.file.buffer.toString('base64'),
        uploaderId: req.user?.id || null,
      },
    });

    // Best-effort local disk cache (non-fatal if disk is read-only or ephemeral)
    try {
      const diskPath = path.join(getUploadDirectory(), safeFilename);
      fs.writeFileSync(diskPath, req.file.buffer);
    } catch {
      // Safe to ignore because DB copy is primary
    }

    const fileUrl = `/uploads/${safeFilename}`;
    res.json({
      url: fileUrl,
      originalName: req.file.originalname,
      size: req.file.size,
    });
  } catch (error: any) {
    console.error('Upload failed:', error);
    res.status(500).json({ error: error.message || 'File upload failed.' });
  }
});

async function serveStoredFile(res: Response, safeFilename: string): Promise<boolean> {
  const dbFile = await prisma.uploadedFile.findUnique({ where: { filename: safeFilename } });
  if (dbFile) {
    const buf = Buffer.from(dbFile.dataBase64, 'base64');
    const cleanDownloadName = dbFile.originalName.replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', dbFile.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${cleanDownloadName}"`);
    res.send(buf);
    return true;
  }

  const diskPath = path.join(getUploadDirectory(), safeFilename);
  if (fs.existsSync(diskPath)) {
    res.sendFile(diskPath);
    return true;
  }

  res.status(404).json({ error: 'Requested file not found.' });
  return false;
}

export async function handleAuthorizedFileDownload(req: Request, res: Response): Promise<void> {
  try {
    const safeFilename = path.basename(req.params.filename as string);

    // Public-readable fleet vehicle images uploaded by Admins (browser <img> tags do not send Bearer tokens).
    // Strict guard: only image files prefixed with `veh-` or linked strictly to a Vehicle.image record (never Booking attachments).
    const lowerExt = path.extname(safeFilename).toLowerCase();
    const isImageExt = ['.png', '.jpg', '.jpeg', '.webp'].includes(lowerExt);
    if (isImageExt) {
      let isPublicVehicleAsset = safeFilename.startsWith('veh-');
      if (!isPublicVehicleAsset) {
        const linkedVehicle = await prisma.vehicle.findFirst({
          where: { image: { contains: safeFilename } },
          select: { id: true },
        });
        if (linkedVehicle) isPublicVehicleAsset = true;
      }
      if (isPublicVehicleAsset) {
        const storedImg = await prisma.uploadedFile.findUnique({
          where: { filename: safeFilename },
          select: { mimeType: true },
        });
        if (!storedImg || storedImg.mimeType.toLowerCase().startsWith('image/')) {
          await serveStoredFile(res, safeFilename);
          return;
        }
      }
    }

    const authHeader = req.headers.authorization;
    const token = (authHeader && authHeader.startsWith('Bearer '))
      ? authHeader.split(' ')[1]
      : (req.query.token as string);

    if (!token) {
      res.status(401).json({ error: 'Authentication required to access permission documents.' });
      return;
    }

    let decoded: any;
    try {
      decoded = jwt.verify(token, getJwtSecret());
    } catch {
      res.status(403).json({ error: 'Invalid or expired authentication token.' });
      return;
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: decoded.id },
      select: { id: true, role: true, status: true, departmentId: true },
    });

    if (!dbUser || dbUser.status !== 'ACTIVE') {
      res.status(403).json({ error: 'User account is inactive or not found.' });
      return;
    }

    // Transport Admins, Master Admin, Principal, and Read-Only COO can inspect all attached sanction letters
    if (['ADMIN', 'SUPER_ADMIN', 'PRINCIPAL', 'EXECUTIVE'].includes(dbUser.role)) {
      await serveStoredFile(res, safeFilename);
      return;
    }

    // Verify ownership via attached booking if already saved
    const attachedBooking = await prisma.booking.findFirst({
      where: { attachmentUrl: { contains: safeFilename } },
    });

    if (attachedBooking) {
      const isOwner = attachedBooking.userId === dbUser.id;
      const isSameDept = Boolean(dbUser.departmentId && attachedBooking.departmentId === dbUser.departmentId);
      if (!isOwner && !isSameDept) {
        res.status(403).json({
          error: 'Access denied: You are not authorized to view permission documents belonging to other faculty or departments.',
        });
        return;
      }
      await serveStoredFile(res, safeFilename);
      return;
    }

    // For unattached files, verify that the requester is the original uploader
    if (safeFilename.startsWith(`u-${dbUser.id}-`)) {
      await serveStoredFile(res, safeFilename);
      return;
    }

    res.status(403).json({
      error: 'Access denied: You are not authorized to access this permission document.',
    });
  } catch (error) {
    console.error('File download error:', error);
    res.status(500).json({ error: 'Failed to retrieve permission document.' });
  }
}

// Authenticated document retrieval route
router.get('/file/:filename', handleAuthorizedFileDownload);

export default router;
