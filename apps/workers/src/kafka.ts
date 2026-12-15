import { setTimeout as sleep } from 'node:timers/promises';
import { TOPICS } from '@distrohub/shared';
import { Kafka, logLevel, Partitioners, type Consumer } from 'kafkajs';
import client from 'prom-client';
import { messages } from './metrics.ts';

if (!process.env.KAFKA_BROKERS) throw new Error('KAFKA_BROKERS is not set');
const kafka = new Kafka({ clientId: 'workers', brokers: process.env.KAFKA_BROKERS.split(','), logLevel: logLevel.ERROR });
export const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });

/** Messages not yet committed per group and topic, asked from Kafka each time /metrics is scraped. */
const lagAdmin = kafka.admin();
let lagConnected: Promise<void> | undefined;
const watched: { groupId: string; topics: string[] }[] = [];
new client.Gauge({
  name: 'kafka_consumer_lag',
  help: 'Messages not yet processed',
  labelNames: ['group', 'topic'] as const,
  async collect() {
    try {
      lagConnected ??= lagAdmin.connect().catch((err) => {
        lagConnected = undefined;
        throw err;
      });
      await lagConnected;
      for (const { groupId, topics } of watched) {
        for (const { topic, partitions } of await lagAdmin.fetchOffsets({ groupId, topics })) {
          const ends = await lagAdmin.fetchTopicOffsets(topic);
          let total = 0;
          for (const { partition, offset } of partitions) {
            const end = ends.find((e) => e.partition === partition)!;
            // -1 = nothing committed yet: everything still in the partition is waiting
            total += Number(end.high) - Number(offset === '-1' ? end.low : offset);
          }
          this.set({ group: groupId, topic }, total);
        }
      }
    } catch (err) {
      // the rest of /metrics must still answer while Kafka is down
      this.reset();
      console.error(`consumer lag unavailable: ${(err as Error).message}`);
    }
  },
});

/** Creates the topics that are missing; existing ones are left as they are. */
export async function ensureTopics() {
  const admin = kafka.admin();
  await admin.connect();
  await admin.createTopics({
    waitForLeaders: true,
    topics: Object.values(TOPICS).map((topic) => ({ topic, numPartitions: 3 })),
  });
  await admin.disconnect();
}

/** Tries once per delay plus once more; then hands the message to `deadLetter` and moves on. */
export async function withRetry(
  handle: () => Promise<void>,
  deadLetter: (err: Error) => Promise<void>,
  delays = [1000, 2000],
): Promise<'ok' | 'retried' | 'dead_letter'> {
  for (let attempt = 0; ; attempt++) {
    try {
      await handle();
      return attempt ? 'retried' : 'ok';
    } catch (err) {
      console.error(`attempt ${attempt + 1} failed: ${(err as Error).message}`);
      if (attempt >= delays.length) {
        await deadLetter(err as Error);
        return 'dead_letter';
      }
      await sleep(delays[attempt]);
    }
  }
}

/** Which consumer groups have joined, for /health. */
export const groups: Record<string, string> = {};

export async function runConsumer(
  name: string,
  topics: string[],
  handle: (event: any, topic: string) => Promise<void>,
): Promise<Consumer> {
  const groupId = `distrohub.${name}`;
  const consumer = kafka.consumer({ groupId });
  watched.push({ groupId, topics });
  groups[name] = 'starting';
  consumer.on(consumer.events.GROUP_JOIN, () => (groups[name] = 'ok'));
  consumer.on(consumer.events.CRASH, () => (groups[name] = 'down'));
  await consumer.connect();
  // a group that starts for the first time reads what was published before it existed
  await consumer.subscribe({ topics, fromBeginning: true });
  await consumer.run({
    eachMessage: async ({ topic, partition, message }) => {
      const reqId = message.headers?.['x-request-id']?.toString();
      const result = await withRetry(
        () => handle(JSON.parse(String(message.value)), topic),
        async (err) => {
          // if this send fails too, the offset is not committed and Kafka delivers the message again
          await producer.send({
            topic: TOPICS.deadLetter,
            messages: [{
              key: message.key,
              value: message.value,
              headers: { ...message.headers, topic, partition: String(partition), offset: message.offset, group: groupId, error: err.message },
            }],
          });
        },
      );
      messages.inc({ group: groupId, result });
      console.log(JSON.stringify({ reqId, group: groupId, topic, offset: message.offset, result }));
    },
  });
  return consumer;
}
