import { Client } from 'minio';
import { db } from './db.ts';

const { MINIO_ENDPOINT, MINIO_ACCESS_KEY, MINIO_SECRET_KEY } = process.env;
if (!MINIO_ENDPOINT || !MINIO_ACCESS_KEY || !MINIO_SECRET_KEY) throw new Error('MINIO_* is not set');
const endpoint = new URL(MINIO_ENDPOINT);
export const BUCKET = 'distrohub';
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

/** Stores a generated file and records its metadata. Same key again just overwrites. */
export async function save(key: string, body: Buffer, contentType: string) {
  await minio.putObject(BUCKET, key, body, body.length, { 'Content-Type': contentType });
  await db.query(
    `INSERT INTO files (key, size, content_type) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET size = excluded.size`,
    [key, body.length, contentType],
  );
}

export async function load(key: string): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of await minio.getObject(BUCKET, key)) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}
