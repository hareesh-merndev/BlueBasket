import PDFDocument from 'pdfkit';
import { getSettings } from './settingsService.js';
import { round2 } from '../utils/helpers.js';

/** Streams a GST-style invoice for the order. */
export async function streamInvoice(order, res) {
  const s = await getSettings();
  const cur = s.general.currency === 'INR' ? 'Rs. ' : `${s.general.currency} `;
  const m = (n) => cur + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const number = `${s.tax.invoicePrefix}-${order.orderNumber}`;
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: number } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${number}.pdf"`);
  doc.pipe(res);

  const L = 40;
  const R = 555;
  doc.font('Helvetica-Bold').fontSize(18).fillColor('#1455d9').text(s.tax.legalName || s.general.name, L, 40, { width: 300 });
  doc.font('Helvetica').fontSize(9).fillColor('#444');
  if (s.general.address) doc.text(s.general.address, { width: 280 });
  if (s.tax.gstin) doc.text(`GSTIN: ${s.tax.gstin}`);
  const leftEnd = doc.y;
  doc.font('Helvetica-Bold').fontSize(13).fillColor('#111').text(s.tax.gstin ? 'TAX INVOICE' : 'INVOICE', 355, 42, { width: 200, align: 'right' });
  doc.font('Helvetica').fontSize(9).fillColor('#444')
    .text(`Invoice: ${number}`, 355, 62, { width: 200, align: 'right' })
    .text(`Order date: ${order.createdAt.toLocaleDateString('en-IN', { timeZone: s.general.timezone })}`, { width: 200, align: 'right' })
    .text(`Payment: ${order.paymentMethod} (${order.paymentStatus})`, { width: 200, align: 'right' });

  let y = Math.max(leftEnd, doc.y) + 18;
  const a = order.address;
  doc.font('Helvetica-Bold').fillColor('#111').text('Deliver to', L, y);
  doc.font('Helvetica').fillColor('#444').text([a.fullName, a.line1, a.line2, a.landmark, `${a.city}, ${a.state} ${a.pincode}`, a.phone].filter(Boolean).join('\n'), { width: 300 });
  y = doc.y + 18;

  const cols = [['Item', L + 6, 205, 'left'], ['Qty', 255, 30, 'right'], ['Price', 290, 65, 'right'], ['Discount', 358, 60, 'right'], ['GST', 420, 60, 'right'], ['Total', 484, 66, 'right']];
  const head = () => {
    doc.rect(L, y, R - L, 20).fill('#eaf1ff');
    doc.fillColor('#111').font('Helvetica-Bold').fontSize(9);
    cols.forEach(([t, x, w, align]) => doc.text(t, x, y + 6, { width: w, align }));
    y += 26;
    doc.font('Helvetica').fillColor('#222');
  };
  head();
  for (const i of order.items) {
    const name = [i.name, [i.color, i.size].filter(Boolean).join(' / '), `SKU ${i.sku}`].filter(Boolean).join('\n');
    const h = doc.heightOfString(name, { width: 205 }) + 8;
    if (y + h > 740) { doc.addPage(); y = 40; head(); }
    [name, String(i.quantity), m(i.price), m(i.discount), `${m(i.taxAmount)}\n(${i.taxRate}%)`, m(i.lineTotal)].forEach((t, n) => doc.text(t, cols[n][1], y, { width: cols[n][2], align: cols[n][3] }));
    y += Math.max(h, 28);
    doc.moveTo(L, y - 4).lineTo(R, y - 4).strokeColor('#dde5f2').stroke();
  }
  if (y > 620) { doc.addPage(); y = 40; }

  const t = order.amounts;
  const intra = a.state.trim().toLowerCase() === (s.general.state || '').trim().toLowerCase();
  const rows = [
    ['Subtotal', m(t.subtotal)], ['Discount', `- ${m(t.discount)}`], ['Delivery', m(t.shipping)],
    ...(t.codFee ? [['Cash on Delivery fee', m(t.codFee)]] : []),
    ...(t.tax ? (intra ? [['CGST', m(round2(t.tax / 2))], ['SGST', m(round2(t.tax - round2(t.tax / 2)))]] : [['IGST', m(t.tax)]]).map(([k, v]) => [`${k} (${order.taxInclusive ? 'included' : 'added'})`, v]) : []),
  ];
  y += 8;
  for (const [k, v] of rows) { doc.text(k, 330, y, { width: 130 }).text(v, 460, y, { width: 90, align: 'right' }); y += 15; }
  doc.font('Helvetica-Bold').fontSize(11).text('Total', 330, y + 4, { width: 130 }).text(m(t.total), 440, y + 4, { width: 110, align: 'right' });
  if (s.tax.invoiceNote) doc.font('Helvetica').fontSize(9).fillColor('#666').text(s.tax.invoiceNote, L, y + 50, { width: R - L });
  doc.end();
}
