import { randomUUID } from 'node:crypto';
import { TOPICS, type Events, type Topic } from '@distrohub/shared';
import { Kafka, logLevel, Partitioners } from 'kafkajs';
import { requestId } from './request-log.ts';

if (!process.env.KAFKA_BROKERS) throw new Error('KAFKA_BROKERS is not set');
const producer = new Kafka({
  clientId: 'backend',
  brokers: process.env.KAFKA_BROKERS.split(','),
  logLevel: logLevel.ERROR,
  retry: { retries: 2, initialRetryTime: 200 },
}).producer({ createPartitioner: Partitioners.DefaultPartitioner });
let connecting: Promise<void> | undefined;

/** Swappable, so tests can record events without a broker. */
export const bus = {
  async send(topic: string, key: string, value: string, headers?: Record<string, string>) {
    connecting ??= producer.connect().catch((err) => {
      connecting = undefined;
      throw err;
    });
    await connecting;
    await producer.send({ topic, messages: [{ key, value, headers }] });
  },
};

export const disconnectEvents = () => producer.disconnect();

/**
 * Call after the database commit. A failure is logged and the request still succeeds.
 * shortcut: no outbox, so an event is lost if Kafka is down right then; add one if events must never be lost
 */
export async function publish<T extends Topic>(topic: T, key: string | number, data: Omit<Events[T], 'eventId' | 'at'>) {
  const event = { eventId: randomUUID(), at: new Date().toISOString(), ...data };
  const reqId = requestId.getStore();
  await bus
    .send(topic, String(key), JSON.stringify(event), reqId ? { 'x-request-id': reqId } : undefined)
    .catch((err) => console.error(`publish ${topic} ${key} failed: ${err.message}`));
}

export const audit = (actor: string, action: string, entity: string, entityId: number, data: object = {}) =>
  publish(TOPICS.audit, entityId, { actor, action, entity, entityId, data });
