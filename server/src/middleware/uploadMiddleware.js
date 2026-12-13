import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import multer from 'multer';

export const uploadRoot = fileURLToPath(new URL('../../uploads/', import.meta.url));
fs.mkdirSync(uploadRoot, { recursive: true });

const allowed = new Map([
  ['.png','image/png'], ['.jpg','image/jpeg'], ['.jpeg','image/jpeg'],
  ['.webp','image/webp'], ['.pdf','application/pdf'], ['.txt','text/plain']
]);

export const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, callback) => callback(null, uploadRoot),
    filename: (_req, file, callback) => callback(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 5, fields: 0 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (allowed.get(extension) !== file.mimetype) {
      const error = new Error('Only PNG, JPEG, WEBP, PDF, and TXT files are allowed');
      error.status = 400;
      return callback(error);
    }
    callback(null, true);
  }
});
