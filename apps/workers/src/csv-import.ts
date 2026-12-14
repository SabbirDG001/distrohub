import type { Events } from '@distrohub/shared';
import { db } from './db.ts';
import { load } from './storage.ts';

const HEADER = 'model,category,price,serial,warehouse_id';

/** shortcut: plain comma split, no quoted fields; use a CSV library if model names ever need commas */
export function parseCsv(text: string) {
  const [header, ...lines] = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (header?.trim() !== HEADER) throw new Error(`first line must be: ${HEADER}`);
  return lines.map((line, n) => {
    const [model = '', category = '', price = '', serial = '', warehouseId = ''] = line.split(',').map((v) => v.trim());
    const bad = (why: string) => new Error(`row ${n + 2}: ${why}`);
    if (!model) throw bad('model is empty');
    if (!['fridge', 'tv', 'ac', 'phone'].includes(category)) throw bad('category must be fridge, tv, ac or phone');
    if (!/^\d+(\.\d{1,2})?$/.test(price)) throw bad('price must be a number');
    if (serial && !/^[1-9]\d*$/.test(warehouseId)) throw bad('a serial needs a warehouse_id');
    return { model, category, price, serial, warehouseId: Number(warehouseId) };
  });
}

/** All rows or none. Running it twice changes nothing more. Stock counts are not touched. */
export async function importCsv(text: string) {
  const rows = parseCsv(text);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    for (const r of rows) {
      const product = await client.query(
        `INSERT INTO products (model, category, price) VALUES ($1, $2, $3)
         ON CONFLICT (model) DO UPDATE SET category = excluded.category, price = excluded.price RETURNING id`,
        [r.model, r.category, r.price],
      );
      if (r.serial) {
        await client.query(
          'INSERT INTO serial_numbers (serial, product_id, warehouse_id) VALUES ($1, $2, $3) ON CONFLICT (serial) DO NOTHING',
          [r.serial, product.rows[0].id, r.warehouseId],
        );
      }
    }
    await client.query('COMMIT');
    return rows.length;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function csvImport({ key }: Events['import.requested']) {
  console.log(`imported ${await importCsv(await load(key))} rows from ${key}`);
}
