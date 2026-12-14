import { createServer } from 'node:http';
import client from 'prom-client';

client.collectDefaultMetrics();
export const messages = new client.Counter({
  name: 'worker_messages_total',
  help: 'Kafka messages handled',
  labelNames: ['group', 'result'] as const,
});
const requests = new client.Counter({
  name: 'http_requests_total',
  help: 'HTTP requests',
  labelNames: ['method', 'route', 'status_code'] as const,
});

/** The only HTTP a worker speaks: /health and /metrics. */
export const httpServer = (healthy: () => Promise<Record<string, string>>) =>
  createServer(async (req, res) => {
    let route = 'unmatched';
    res.on('finish', () => requests.inc({ method: req.method, route, status_code: res.statusCode }));
    try {
      if (req.url === '/health') {
        route = '/health';
        const state = await healthy();
        const ok = Object.values(state).every((v) => v === 'ok');
        res.writeHead(ok ? 200 : 503, { 'content-type': 'application/json' }).end(JSON.stringify(state));
      } else if (req.url === '/metrics') {
        route = '/metrics';
        res.writeHead(200, { 'content-type': client.register.contentType }).end(await client.register.metrics());
      } else {
        res.writeHead(404).end();
      }
    } catch (err) {
      console.error(err);
      res.writeHead(500).end();
    }
  });
