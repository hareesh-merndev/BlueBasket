import Notification from '../models/Notification.js';
import User from '../models/User.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { sendMail } from './mailService.js';
import { getSettings } from './settingsService.js';

/**
 * One entry point per audience. Each channel (in-app, email) is independent, so another
 * channel such as SMS or push can be added here without touching the callers.
 */
export async function notifyUser(userId, { type, title, message = '', link = '', email }) {
  try {
    await Notification.create({ user: userId, type, title, message, link });
    if (email) {
      const user = await User.findById(userId).select('email status');
      if (user && user.status !== 'deleted') {
        await sendMail({
          to: user.email, subject: title, heading: title, lines: [message, ...(email.lines || [])].filter(Boolean),
          button: link ? { label: email.label || 'View details', url: `${env.CLIENT_URL}${link}` } : undefined,
        });
      }
    }
  } catch (err) {
    logger.error({ err }, 'Notification failed');
  }
}

export async function notifyAdmins({ permission, type, title, message = '', link = '' }) {
  try {
    await Notification.create({ permission, type, title, message, link });
  } catch (err) {
    logger.error({ err }, 'Admin notification failed');
  }
}

export async function notifyLowStock(items) {
  for (const p of items) {
    await notifyAdmins({
      permission: 'inventory.manage', type: 'stock', link: `/inventory?search=${encodeURIComponent(p.sku)}`,
      title: p.stock === 0 ? `Out of stock: ${p.name}` : `Low stock: ${p.name}`, message: `${p.stock} left (SKU ${p.sku})`,
    });
  }
}

const money = (n, currency) => new Intl.NumberFormat('en-IN', { style: 'currency', currency }).format(n);

/** Customer messages for each order event, honouring the email switches in store settings. */
export async function notifyOrder(order, event, extra = {}) {
  const s = await getSettings();
  const t = s.email.templates;
  const total = money(order.amounts.total, s.general.currency);
  const n = order.orderNumber;
  const events = {
    placed: ['order', `Order ${n} confirmed`, `Thank you for your order. Total: ${total}.`, t.orderConfirmation],
    paid: ['payment', `Payment received for order ${n}`, `We received your payment of ${total}.`, t.paymentConfirmation],
    paymentFailed: ['payment', `Payment not completed for order ${n}`, 'No payment was confirmed. You can try again from your order page.', t.paymentConfirmation],
    expired: ['payment', `Order ${n} was not paid in time`, 'The order was cancelled and nothing was charged. If money left your account, it will be refunded.', t.paymentConfirmation],
    status: [['Shipped', 'Out for Delivery', 'Delivered'].includes(order.status) ? 'delivery' : 'order', `Order ${n}: ${order.status}`, extra.message || `Your order is now ${order.status.toLowerCase()}.`, ['Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'].includes(order.status) && t.shipping],
    return: ['return', extra.title || `Update on your return for order ${n}`, extra.message || '', true],
    refund: ['payment', `Refund for order ${n}`, extra.message || '', true],
  };
  const [type, title, message, email] = events[event];
  const lines = [];
  if (event === 'placed') {
    lines.push(...order.items.map((i) => `${i.quantity} × ${i.name}`));
    if (t.orderNote) lines.push(t.orderNote);
  }
  if (order.shipment?.trackingNumber && order.status === 'Shipped') lines.push(`Courier: ${order.shipment.courier || '-'}. Tracking number: ${order.shipment.trackingNumber}`);
  await notifyUser(order.user, { type, title, message, link: `/account/orders/${n}`, email: email ? { lines, label: 'View order' } : null });
}
