import type { RequestHandler } from 'express';
import { createRemoteJWKSet, errors, jwtVerify } from 'jose';
import { HttpError } from './orders.ts';

export type User = { username: string; roles: string[]; dealerId: number | null };

const issuer = process.env.KEYCLOAK_ISSUER;
if (!issuer) throw new Error('KEYCLOAK_ISSUER is not set');
// inside the cluster the issuer host (localhost) is not reachable, so the keys come from the Keycloak Service
const jwks = createRemoteJWKSet(new URL(process.env.KEYCLOAK_JWKS_URL || `${issuer}/protocol/openid-connect/certs`));

export const auth: RequestHandler = async (req, res, next) => {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) throw new HttpError(401, 'missing bearer token');
  const { payload } = await jwtVerify<any>(token, jwks, { issuer, algorithms: ['RS256'], requiredClaims: ['exp'] }).catch((err) => {
    // Keycloak being unreachable is our fault, not the caller's
    if (err instanceof errors.JWKSTimeout || !(err instanceof errors.JOSEError)) throw err;
    throw new HttpError(401, 'invalid token');
  });
  // azp: only tokens issued to our own client, not to any other client in the realm
  if (payload.azp !== 'distrohub-frontend') throw new HttpError(401, 'invalid token');
  res.locals.user = {
    username: payload.preferred_username,
    roles: payload.realm_access?.roles ?? [],
    dealerId: payload.dealer_id ?? null,
  } satisfies User;
  next();
};

const has = (user: User, role: string) => user.roles.includes(role);

/** The dealer a user is limited to, or null for staff who see every dealer. */
export const dealerScope = (user: User): number | null =>
  has(user, 'super_admin') || has(user, 'warehouse_manager') ? null : user.dealerId;

export const allow =
  (...roles: string[]): RequestHandler =>
  (_req, res, next) => {
    const user: User = res.locals.user;
    if (!roles.some((r) => has(user, r))) throw new HttpError(403, 'forbidden');
    // a dealer account that is not linked to a dealer must not fall through to "see everything"
    const staff = has(user, 'super_admin') || has(user, 'warehouse_manager');
    if (!staff && has(user, 'dealer') && user.dealerId === null) throw new HttpError(403, 'forbidden');
    next();
  };
