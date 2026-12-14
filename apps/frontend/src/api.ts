import { useCallback, useEffect, useState } from 'react';
import { keycloak } from './auth.ts';

const base = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';

/** Calls the gateway (never the backend directly). A body makes it a POST. */
export async function api<T>(path: string, body?: unknown): Promise<T> {
  // refresh a token that is about to expire; if the session is gone, sign in again
  await keycloak.updateToken(30).catch(() => keycloak.login());
  const res = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      authorization: `Bearer ${keycloak.token}`,
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `request failed (${res.status})`);
  return data as T;
}

/** GETs a path; null means "not for this role", so nothing is requested. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (path === null) return;
    let stale = false;
    api<T>(path).then(
      (d) => !stale && (setData(d), setError(undefined)),
      (e: Error) => !stale && setError(e.message),
    );
    return () => {
      stale = true;
    };
  }, [path, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, reload };
}

/** Puts a file into MinIO with a presigned URL; returns the key for the call that records it. */
export async function upload(kind: 'product-image' | 'csv', file: File) {
  // Windows often reports .csv files as an Excel type
  const contentType = kind === 'csv' ? 'text/csv' : file.type;
  const { key, url } = await api<{ key: string; url: string }>('/uploads', { kind, contentType });
  const res = await fetch(url, { method: 'PUT', headers: { 'content-type': contentType }, body: file });
  if (!res.ok) throw new Error(`upload failed (${res.status})`);
  return key;
}
