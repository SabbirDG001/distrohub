import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

/** One JSON line per request, tagged with the gateway's X-Request-Id. */
export const requestLog: RequestHandler = (req, res, next) => {
  const given = req.get('x-request-id');
  const reqId = given && /^[\w.-]{1,64}$/.test(given) ? given : randomUUID();
  const start = Date.now();
  const path = req.path;
  res.on('finish', () => {
    console.log(JSON.stringify({ reqId, method: req.method, path, status: res.statusCode, ms: Date.now() - start }));
  });
  next();
};
