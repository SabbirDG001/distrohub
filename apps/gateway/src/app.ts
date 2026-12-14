import { randomUUID } from 'node:crypto';
import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import client from 'prom-client';
import { auth, HttpError } from './auth.ts';
import { redis } from './redis.ts';

const backend = process.env.BACKEND_URL;
if (!backend) throw new Error('BACKEND_URL is not set');
const limit = Number(process.env.RATE_LIMIT ?? 100);
if (!(Number.isInteger(limit) && limit > 0)) throw new Error('RATE_LIMIT must be a positive integer');

client.collectDefaultMetrics();
const labelNames = ['method', 'route', 'status_code'] as const;
const requests = new client.Counter({ name: 'http_requests_total', help: 'HTTP requests', labelNames });
const duration = new client.Histogram({ name: 'http_request_duration_seconds', help: 'HTTP request latency', labelNames });

/** Request ID (passed on to the backend and back to the caller), metrics and one log line. */
const observe: RequestHandler = (req, res, next) => {
  const given = req.get('x-request-id');
  const reqId = given && /^[\w.-]{1,64}$/.test(given) ? given : randomUUID();
  req.headers['x-request-id'] = reqId;
  res.set('X-Request-Id', reqId);
  const start = Date.now();
  const path = req.path;
  const end = duration.startTimer();
  res.on('finish', () => {
    // never the raw path as a label: keeps cardinality bounded
    const labels = { method: req.method, route: req.route?.path ?? 'proxy', status_code: res.statusCode };
    requests.inc(labels);
    end(labels);
    console.log(JSON.stringify({ reqId, method: req.method, path, status: res.statusCode, ms: Date.now() - start }));
  });
  next();
};

// The admin panel is the only browser origin allowed; preflights carry no token, so this runs before auth.
const origin = process.env.CORS_ORIGIN ?? 'http://localhost:5173';
const cors: RequestHandler = (req, res, next) => {
  res.vary('Origin');
  if (req.get('origin') !== origin) return next();
  res.set({
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Expose-Headers': 'X-Request-Id, X-Cache, Retry-After',
  });
  if (req.method !== 'OPTIONS') return next();
  res.set({
    'Access-Control-Allow-Methods': 'GET, POST',
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Max-Age': '600',
  });
  res.sendStatus(204);
};

// shortcut: fixed one-minute window, so a burst across the boundary can reach 2x; use a sliding window if that matters
const rateLimit: RequestHandler = async (_req, res, next) => {
  const now = Math.floor(Date.now() / 1000);
  const key = `rl:${res.locals.userId}:${Math.floor(now / 60)}`;
  const [count] = await redis
    .multi()
    .incr(key)
    .expire(key, 60)
    .exec()
    .catch((err) => {
      console.error('rate limit unavailable:', err.message);
      throw new HttpError(503, 'service unavailable');
    });
  if (Number(count) > limit) {
    res.set('Retry-After', String(60 - (now % 60)));
    throw new HttpError(429, 'rate limit exceeded');
  }
  next();
};

export const app = express();
app.disable('x-powered-by');
app.use(observe);
app.use(cors);

app.get('/health', async (_req, res) => {
  const state = await redis.ping().then(() => 'ok', () => 'down');
  res.status(state === 'ok' ? 200 : 503).json({ redis: state });
});

app.get('/metrics', async (_req, res) => {
  res.type(client.register.contentType).send(await client.register.metrics());
});

app.use(auth, rateLimit, createProxyMiddleware({ target: backend }));

app.use(((err, _req, res, _next) => {
  const status: number = err.status ?? 500;
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'internal error' : err.message });
}) as ErrorRequestHandler);
