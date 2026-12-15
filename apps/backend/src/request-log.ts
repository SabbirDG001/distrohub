import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

/** The current request's ID, so code that publishes events can pass it on. */
export const requestId = new AsyncLocalStorage<string>();

/** One JSON line per request, tagged with the gateway's X-Request-Id. */
export const requestLog: RequestHandler = (req, res, next) => {
  const given = req.get('x-request-id');
  const reqId = given && /^[\w.-]{1,64}$/.test(given) ? given : randomUUID();
  const start = Date.now();
  const path = req.path;
  res.on('finish', () => {
    console.log(JSON.stringify({ reqId, method: req.method, path, status: res.statusCode, ms: Date.now() - start }));
  });
  requestId.run(reqId, next);
};
