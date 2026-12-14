import pg from 'pg';

function pool(url: string | undefined, name: string) {
  if (!url) throw new Error(`Missing database URL for ${name}`);
  const p = new pg.Pool({ connectionString: url, application_name: name, max: 5, connectionTimeoutMillis: 3000 });
  // an idle client dropped by the server must not crash the process
  p.on('error', (err) => console.error(`${name}: ${err.message}`));
  return p;
}

export const write = pool(process.env.DATABASE_URL, 'backend-rw'); // primary
export const read = pool(process.env.DATABASE_READ_URL, 'backend-ro'); // replica
