import { mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v2 as cloudinary } from 'cloudinary';
import { env, isProd } from '../config/env.js';
import { logger } from '../config/logger.js';
import { fail } from '../utils/http.js';
import { randomToken } from '../utils/crypto.js';

export const UPLOAD_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'uploads');
const useCloud = Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);
if (useCloud) {
  cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET, secure: true });
}

/** Decides the type from the file's own bytes; the browser's claimed type is not trusted. */
export function sniffImage(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export async function storeImage(file, folder = 'general') {
  const ext = sniffImage(file.buffer);
  if (!ext) fail(400, 'Please upload a JPG, PNG or WebP image', 'INVALID_FILE');
  if (useCloud) {
    const r = await new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream({ folder: `shop/${folder}`, resource_type: 'image', transformation: [{ width: 1600, height: 1600, crop: 'limit', quality: 'auto' }] }, (e, out) => (e ? reject(e) : resolve(out)))
        .end(file.buffer);
    });
    return { url: r.secure_url, publicId: r.public_id };
  }
  if (isProd) fail(503, 'Image uploads need Cloudinary to be configured', 'UPLOADS_UNAVAILABLE');
  await mkdir(path.join(UPLOAD_DIR, folder), { recursive: true });
  const name = `${folder}/${randomToken(16)}.${ext}`;
  await writeFile(path.join(UPLOAD_DIR, name), file.buffer);
  return { url: `/uploads/${name}`, publicId: name };
}

export async function removeImage(image) {
  if (!image?.publicId) return;
  try {
    if (image.url?.startsWith('/uploads/')) {
      const target = path.resolve(UPLOAD_DIR, image.publicId);
      if (target.startsWith(path.resolve(UPLOAD_DIR) + path.sep)) await unlink(target);
    } else if (useCloud) await cloudinary.uploader.destroy(image.publicId);
  } catch (err) {
    logger.warn({ err: err.message }, 'Could not remove image');
  }
}
