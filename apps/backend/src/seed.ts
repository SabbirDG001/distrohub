// Sample data. Wipes all business tables first, so it is safe to re-run.
import { write } from './db.ts';

const warehouses = [
  ['Dhaka Central', 'Dhaka'],
  ['Chattogram Port', 'Chattogram'],
  ['Khulna Hub', 'Khulna'],
];

const products: [model: string, category: string, price: number][] = [
  ['FrostLine 190L Single Door', 'fridge', 24500],
  ['FrostLine 260L Double Door', 'fridge', 38900],
  ['FrostLine 345L No-Frost', 'fridge', 56500],
  ['FrostLine 500L Side-by-Side', 'fridge', 112000],
  ['Vista 32" HD', 'tv', 17900],
  ['Vista 43" Full HD', 'tv', 31500],
  ['Vista 55" 4K', 'tv', 62000],
  ['Vista 65" 4K QLED', 'tv', 118000],
  ['AirCool 1.0 Ton', 'ac', 36800],
  ['AirCool 1.5 Ton Inverter', 'ac', 54500],
  ['AirCool 2.0 Ton Inverter', 'ac', 72000],
  ['AirCool 2.0 Ton Cassette', 'ac', 98500],
  ['Orbit A1 64GB', 'phone', 9990],
  ['Orbit A3 128GB', 'phone', 15990],
  ['Orbit S5 256GB', 'phone', 34990],
  ['Orbit S5 Pro 512GB', 'phone', 52990],
];

const dealers = [
  ['Rahman Electronics', 'Dhaka'],
  ['City Appliance House', 'Dhaka'],
  ['Uttara Digital Point', 'Dhaka'],
  ['Karnaphuli Traders', 'Chattogram'],
  ['Agrabad Electro Mart', 'Chattogram'],
  ['Sundarban Sales Center', 'Khulna'],
  ['Jessore Home Gallery', 'Jashore'],
  ['Padma Enterprise', 'Rajshahi'],
  ['Surma Electronics', 'Sylhet'],
  ['Barind Distribution', 'Bogura'],
];

const client = await write.connect();
try {
  await client.query('BEGIN');
  await client.query(
    'TRUNCATE warehouses, products, serial_numbers, stock, dealers, orders, order_items, shipments, audit_log, files, notifications RESTART IDENTITY',
  );
  for (const w of warehouses) await client.query('INSERT INTO warehouses (name, city) VALUES ($1, $2)', w);
  for (const p of products) await client.query('INSERT INTO products (model, category, price) VALUES ($1, $2, $3)', p);
  for (const [i, d] of dealers.entries()) {
    await client.query('INSERT INTO dealers (name, city, phone) VALUES ($1, $2, $3)', [
      ...d,
      `+880-1700-0000${String(i).padStart(2, '0')}`,
    ]);
  }
  // 5..64 units, varied but the same on every run
  await client.query(`
    INSERT INTO stock (warehouse_id, product_id, quantity)
    SELECT w.id, p.id, 5 + (w.id * 17 + p.id * 13) % 60 FROM warehouses w, products p`);
  // a few serials per product per warehouse
  await client.query(`
    INSERT INTO serial_numbers (serial, product_id, warehouse_id)
    SELECT format('DH-%s-%s-%s', lpad(p.id::text, 3, '0'), w.id, lpad(n::text, 4, '0')), p.id, w.id
    FROM products p, warehouses w, generate_series(1, 3) n`);
  await client.query('COMMIT');
  console.log(`seeded ${warehouses.length} warehouses, ${products.length} products, ${dealers.length} dealers`);
} catch (err) {
  await client.query('ROLLBACK');
  throw err;
} finally {
  client.release();
  await write.end();
}
