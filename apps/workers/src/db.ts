import pg from 'pg';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
// primary only: a worker must see the row the event is about, which the replica may not have yet
export const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, application_name: 'workers', max: 5, connectionTimeoutMillis: 3000 });
db.on('error', (err) => console.error(`db: ${err.message}`));
