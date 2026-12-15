// Same token checks as apps/backend/src/auth.ts. The backend verifies again and enforces roles.
import type { RequestHandler } from 'express';
import { createRemoteJWKSet, errors, jwtVerify } from 'jose';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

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
  res.locals.userId = payload.sub ?? payload.preferred_username;
  next();
};
