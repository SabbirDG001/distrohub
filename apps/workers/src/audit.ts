import type { Events } from '@distrohub/shared';
import { db } from './db.ts';

export async function auditLog(e: Events['audit']) {
  // eventId makes a redelivered event a no-op
  await db.query(
    `INSERT INTO audit_log (actor, action, entity, entity_id, data, created_at, event_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (event_id) DO NOTHING`,
    [e.actor, e.action, e.entity, e.entityId, JSON.stringify(e.data), e.at, e.eventId],
  );
}
