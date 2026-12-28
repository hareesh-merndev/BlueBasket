import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import { reconcile } from '../services/paymentService.js';
import { fakePaytm } from './fakePaytm.js';
import { checkout, client, customer, line, product, settings, staff, startDb, stockOf, stopDb } from './helpers.js';

const gw = fakePaytm({ mid: 'TESTMID123', key: 'abcdefghijklmnop' });
beforeAll(async () => { await startDb(); await gw.start(); });
afterAll(async () => { await gw.stop(); await stopDb(); });
beforeEach(async () => { gw.down = false; gw.refundResult = 'TXN_SUCCESS'; await settings({ 'payment.paytmEnabled': true, 'payment.autoRefund': true }); });

const external = (path, body) => client().agent.post(`/api/payments/paytm/${path}`).type('form').send(body);
async function order(qty = 1) {
  const p = await product({ stock: 5 });
  const c = await customer();
  const { orderNumber } = (await checkout(c, { items: [line(p, qty)], paymentMethod: 'PAYTM' })).body.data;
  const start = await c.post('/payments/paytm/start', { orderNumber });
  return { p, c, orderNumber, start, gid: start.body.data?.fields.orderId, get: () => Order.findOne({ orderNumber }), pay: () => Payment.findOne({ gatewayOrderId: start.body.data.fields.orderId }) };
}

test('the browser gets only a token, never the merchant key', async () => {
  const o = await order();
  expect(o.start.status).toBe(200);
  expect(JSON.stringify(o.start.body)).not.toContain('abcdefghijklmnop');
  expect(o.start.body.data.fields).toMatchObject({ mid: 'TESTMID123' });
  expect((await o.get()).status).toBe('Pending');
  expect(await stockOf(o.p)).toBe(4); // held while the customer pays
});

test('a verified callback confirms the order; repeats change nothing', async () => {
  const o = await order();
  gw.pay(o.gid);
  const msg = await gw.message(o.gid);
  const all = await Promise.all([external('callback', msg), external('webhook', msg), external('webhook', msg), o.c.get(`/payments/order/${o.orderNumber}`)]);
  expect(all[0].status).toBe(303);
  expect(all[0].headers.location).toContain(`/payment/${o.orderNumber}`);
  const fresh = await o.get();
  expect(fresh).toMatchObject({ status: 'Confirmed', paymentStatus: 'Paid' });
  expect(fresh.timeline.filter((t) => t.status === 'Confirmed')).toHaveLength(1);
  expect((await o.pay()).status).toBe('Success');
  expect((await o.c.post('/payments/paytm/start', { orderNumber: o.orderNumber })).status).toBe(409);
});

test('a forged or tampered success message is refused', async () => {
  const o = await order();
  const forged = { ORDERID: o.gid, STATUS: 'TXN_SUCCESS', TXNAMOUNT: '1000.00', CHECKSUMHASH: 'Zm9yZ2Vk' };
  expect((await external('callback', forged)).status).toBe(303);
  expect((await external('webhook', forged)).status).toBe(400);
  const tampered = { ...(await gw.message(o.gid)), STATUS: 'TXN_SUCCESS' };
  await external('callback', tampered);
  // even a correctly signed "success" is checked with Paytm, which has no such payment
  await external('callback', await gw.message(o.gid, { STATUS: 'TXN_SUCCESS' }));
  expect(await o.get()).toMatchObject({ status: 'Pending', paymentStatus: 'Pending' });
});

test('a wrong amount from the gateway does not confirm the order', async () => {
  const o = await order();
  gw.pay(o.gid, 'TXN_SUCCESS', { amount: '1.00' });
  await external('callback', await gw.message(o.gid));
  expect((await o.get()).status).toBe('Pending');
  expect((await o.pay()).events.at(-1).status).toBe('MISMATCH');
});

test('failed, cancelled and pending payments are handled, and a retry can succeed', async () => {
  const o = await order();
  gw.pay(o.gid, 'TXN_FAILURE', { message: 'Bank declined' });
  let s = (await o.c.get(`/payments/order/${o.orderNumber}`)).body.data;
  expect(s).toMatchObject({ paymentStatus: 'Failed', attempt: 'Failed', canRetry: true });
  const second = (await o.c.post('/payments/paytm/start', { orderNumber: o.orderNumber })).body.data.fields.orderId;
  expect(second).not.toBe(o.gid);
  gw.pay(second, 'PENDING');
  expect((await o.c.post('/payments/paytm/start', { orderNumber: o.orderNumber })).body.code).toBe('PAYMENT_PENDING');
  gw.pay(second, 'TXN_FAILURE', { message: 'User cancelled', code: '141' });
  s = (await o.c.get(`/payments/order/${o.orderNumber}`)).body.data;
  expect(s.attempt).toBe('Cancelled');
  const third = (await o.c.post('/payments/paytm/start', { orderNumber: o.orderNumber })).body.data.fields.orderId;
  gw.pay(third);
  await external('webhook', await gw.message(third));
  expect((await o.get()).paymentStatus).toBe('Paid');
  expect(await Payment.countDocuments({ order: (await o.get())._id })).toBe(3);
});

test('webhook asks Paytm to retry when verification is down', async () => {
  const o = await order();
  gw.pay(o.gid);
  const msg = await gw.message(o.gid);
  gw.down = true;
  expect((await external('webhook', msg)).status).toBe(500);
  expect((await o.get()).status).toBe('Pending');
  gw.down = false;
  expect((await external('webhook', msg)).status).toBe(200);
  expect((await o.get()).status).toBe('Confirmed');
});

test('unpaid orders expire and return stock; a late payment revives the order', async () => {
  const o = await order(2);
  await Order.updateOne({ orderNumber: o.orderNumber }, { payBy: new Date(Date.now() - 1000) });
  await reconcile();
  expect((await o.get()).status).toBe('Cancelled');
  expect(await stockOf(o.p)).toBe(5);
  gw.pay(o.gid);
  await external('webhook', await gw.message(o.gid));
  expect(await o.get()).toMatchObject({ status: 'Confirmed', paymentStatus: 'Paid' });
  expect(await stockOf(o.p)).toBe(3);
});

test('a payment after the customer cancelled is refunded, not fulfilled', async () => {
  const o = await order();
  await o.c.post(`/orders/${o.orderNumber}/cancel`, { reason: 'No longer needed' });
  gw.pay(o.gid);
  await external('webhook', await gw.message(o.gid));
  expect(await o.get()).toMatchObject({ status: 'Cancelled', paymentStatus: 'Refunded' });
  expect(await stockOf(o.p)).toBe(5);
});

test('paying twice for one order refunds the second payment', async () => {
  const o = await order();
  gw.pay(o.gid, 'TXN_FAILURE');
  await o.c.get(`/payments/order/${o.orderNumber}`);
  const second = (await o.c.post('/payments/paytm/start', { orderNumber: o.orderNumber })).body.data.fields.orderId;
  gw.pay(second);
  await external('webhook', await gw.message(second));
  gw.pay(o.gid); // the bank later reports the first attempt as successful too
  await external('webhook', await gw.message(o.gid));
  expect((await o.pay()).refunds).toMatchObject([{ amount: 1000, status: 'Success' }]);
  expect(await o.get()).toMatchObject({ status: 'Confirmed', paymentStatus: 'Paid', refundedAmount: 0 });
});

test('cancelling a paid order refunds it once, including through a pending refund', async () => {
  const o = await order();
  gw.pay(o.gid);
  await o.c.get(`/payments/order/${o.orderNumber}`);
  gw.refundResult = 'PENDING';
  await o.c.post(`/orders/${o.orderNumber}/cancel`, { reason: 'Changed my mind' });
  expect((await o.get()).paymentStatus).toBe('Refund Pending');
  const admin = await staff();
  expect((await admin.post(`/admin/orders/${o.orderNumber}/refund`, { amount: 1000, reason: 'Again' })).status).toBe(400);
  const { refId } = (await o.pay()).refunds[0];
  gw.refunds.get(refId).state = 'TXN_SUCCESS';
  await client().agent.post('/api/payments/paytm/webhook').send({ body: { refId, status: 'SUCCESS' } }).expect(200);
  expect(await o.get()).toMatchObject({ paymentStatus: 'Refunded', refundedAmount: 1000 });
});
