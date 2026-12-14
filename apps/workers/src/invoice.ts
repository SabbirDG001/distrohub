import { TOPICS, type Events } from '@distrohub/shared';
import PDFDocument from 'pdfkit';
import { db } from './db.ts';
import { save } from './storage.ts';

function pdf(title: string, lines: string[]): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.fontSize(18).text(`DistroHub - ${title}`).moveDown();
  doc.fontSize(11);
  for (const line of lines) doc.text(line);
  doc.end();
  return done;
}

async function orderDetails(orderId: number) {
  const { rows } = await db.query(
    `SELECT o.total, to_char(o.created_at, 'YYYY-MM-DD') AS day, d.name AS dealer, d.city, d.phone, w.name AS warehouse
     FROM orders o JOIN dealers d ON d.id = o.dealer_id JOIN warehouses w ON w.id = o.warehouse_id WHERE o.id = $1`,
    [orderId],
  );
  if (!rows[0]) throw new Error(`order ${orderId} not found`);
  const items = await db.query(
    `SELECT p.model, i.qty, i.unit_price FROM order_items i JOIN products p ON p.id = i.product_id
     WHERE i.order_id = $1 ORDER BY p.id`,
    [orderId],
  );
  const o = rows[0];
  const header = [`Order: ${orderId}   Date: ${o.day}`, `Dealer: ${o.dealer}, ${o.city} (${o.phone})`, `From: ${o.warehouse}`, ''];
  return { header, items: items.rows as { model: string; qty: number; unit_price: string }[], total: o.total as string };
}

/** order.placed makes the invoice (with prices); shipment.dispatched makes the delivery challan (without). */
export async function invoice(event: any, topic: string) {
  if (topic === TOPICS.orderPlaced) {
    const { orderId } = event as Events['order.placed'];
    const o = await orderDetails(orderId);
    const lines = o.items.map((i) => `${i.model}   ${i.qty} x BDT ${i.unit_price}`);
    await save(`invoices/order-${orderId}.pdf`, await pdf('Invoice', [...o.header, ...lines, '', `Total: BDT ${o.total}`]), 'application/pdf');
  } else {
    const { shipmentId, orderId, trackingNo, carrier } = event as Events['shipment.dispatched'];
    const o = await orderDetails(orderId);
    const lines = o.items.map((i) => `${i.model}   qty ${i.qty}`);
    await save(
      `challans/shipment-${shipmentId}.pdf`,
      await pdf('Delivery challan', [...o.header, `Carrier: ${carrier}   Tracking: ${trackingNo}`, '', ...lines, '', 'Received by: ________________']),
      'application/pdf',
    );
  }
}
