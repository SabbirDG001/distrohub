// Needs the compose stack up (Keycloak imports the test users), then `npm run migrate` and `npm run seed`.
import type { AddressInfo } from 'node:net';
import { app } from '../src/app.ts';
import { read, write } from '../src/db.ts';
import { bus } from '../src/events.ts';
import { connected, redis } from '../src/redis.ts';

/** Events the app published. Tests record them instead of talking to Kafka. */
export const published: { topic: string; key: string; event: any }[] = [];
bus.send = async (topic, key, value) => {
  published.push({ topic, key, event: JSON.parse(value) });
};

export async function serve() {
  await connected;
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const close = async () => {
    server.close();
    redis.destroy();
    await Promise.all([write.end(), read.end()]);
  };
  return { url, close };
}

/** Access token for a dev test user from deploy/keycloak/realm.json. */
export async function token(username: string): Promise<string> {
  const res = await fetch(`${process.env.KEYCLOAK_ISSUER}/protocol/openid-connect/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'password',
      client_id: 'distrohub-frontend',
      username,
      password: `dev-${username}-pw`,
    }),
  });
  if (!res.ok) throw new Error(`token for ${username}: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { access_token: string }).access_token;
}
