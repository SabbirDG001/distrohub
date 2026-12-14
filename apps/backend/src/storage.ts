import { randomUUID } from 'node:crypto';
import { Client } from 'minio';
import { write } from './db.ts';
import { HttpError } from './orders.ts';

const { MINIO_ENDPOINT, MINIO_ACCESS_KEY, MINIO_SECRET_KEY } = process.env;
if (!MINIO_ENDPOINT || !MINIO_ACCESS_KEY || !MINIO_SECRET_KEY) throw new Error('MINIO_* is not set');
const endpoint = new URL(MINIO_ENDPOINT);
export const BUCKET = 'distrohub';
// the browser uses the signed URLs, so the host signed here must be one it can reach.
// A fixed region keeps signing offline.
export const minio = new Client({
  endPoint: endpoint.hostname,
  port: Number(endpoint.port || (endpoint.protocol === 'https:' ? 443 : 80)),
  useSSL: endpoint.protocol === 'https:',
  accessKey: MINIO_ACCESS_KEY,
  secretKey: MINIO_SECRET_KEY,
  region: 'us-east-1',
});

export async function ensureBucket() {
  if (await minio.bucketExists(BUCKET)) return;
  await minio.makeBucket(BUCKET).catch((err) => {
    if (err.code !== 'BucketAlreadyOwnedByYou') throw err;
  });
}

const MAX_BYTES = 5 * 1024 * 1024;
const kinds = {
  'product-image': { prefix: 'products', types: { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } },
  csv: { prefix: 'imports', types: { 'text/csv': 'csv' } },
} as const;
export type Kind = keyof typeof kinds;

/** A new object key and a presigned PUT for it, valid for 5 minutes. */
export async function createUpload(kind: unknown, contentType: unknown) {
  if (typeof kind !== 'string' || !Object.hasOwn(kinds, kind)) throw new HttpError(400, 'kind must be product-image or csv');
  const { prefix, types } = kinds[kind as Kind];
  if (typeof contentType !== 'string' || !Object.hasOwn(types, contentType)) {
    throw new HttpError(400, `contentType must be one of: ${Object.keys(types).join(', ')}`);
  }
  const key = `${prefix}/${randomUUID()}.${(types as Record<string, string>)[contentType]}`;
  return { key, url: await minio.presignedPutObject(BUCKET, key, 300) };
}

/**
 * Checks what was really uploaded (size and type as MinIO saw them) and records it.
 * shortcut: a presigned PUT cannot cap the size, so an oversized object stays in the bucket
 */
export async function recordUpload(kind: Kind, key: unknown) {
  const { prefix, types } = kinds[kind];
  if (typeof key !== 'string' || !new RegExp(`^${prefix}/[0-9a-f-]{36}\\.[a-z]+$`).test(key)) {
    throw new HttpError(400, 'unknown key');
  }
  const stat = await minio.statObject(BUCKET, key).catch(() => {
    throw new HttpError(400, 'nothing was uploaded under this key');
  });
  const contentType = String(stat.metaData['content-type']);
  if (!Object.hasOwn(types, contentType)) throw new HttpError(400, `file type ${contentType} is not allowed`);
  if (stat.size > MAX_BYTES) throw new HttpError(400, 'file is larger than 5 MB');
  await write.query('INSERT INTO files (key, size, content_type) VALUES ($1, $2, $3) ON CONFLICT (key) DO NOTHING', [
    key,
    stat.size,
    contentType,
  ]);
  return { key, size: stat.size, contentType };
}

export const downloadUrl = (key: string) => minio.presignedGetObject(BUCKET, key, 3600);
