import type { RequestHandler } from 'express';
import client from 'prom-client';

client.collectDefaultMetrics();
export const register = client.register;

const labelNames = ['method', 'route', 'status_code'] as const;
const requests = new client.Counter({ name: 'http_requests_total', help: 'HTTP requests', labelNames });
const duration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request latency',
  labelNames,
});

export const cacheRequests = new client.Counter({
  name: 'cache_requests_total',
  help: 'Redis cache lookups',
  labelNames: ['result'] as const,
});

export const metrics: RequestHandler = (req, res, next) => {
  const end = duration.startTimer();
  res.on('finish', () => {
    // the route pattern, never the raw path: keeps label cardinality bounded
    const route = req.route ? req.baseUrl + req.route.path : 'unmatched';
    const labels = { method: req.method, route, status_code: res.statusCode };
    requests.inc(labels);
    end(labels);
  });
  next();
};
