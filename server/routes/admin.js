import { Router } from 'express';
import * as c from '../controllers/admin/catalogueAdmin.js';
import * as s from '../controllers/admin/salesAdmin.js';
import * as sys from '../controllers/admin/systemAdmin.js';
import * as user from '../controllers/userController.js';
import { me } from '../controllers/authController.js';
import { adminIpGuard, requirePermission as can, requireStaff } from '../middleware/auth.js';
import { auditTrail, csvFile, images, validate } from '../middleware/common.js';
import { authLimiter } from '../middleware/security.js';
import * as v from '../validators/admin.js';
import { changePassword, passwordOnly, reply } from '../validators/shop.js';
import { params } from '../validators/shared.js';

const body = (schema) => validate({ body: schema });
const query = (schema) => validate({ query: schema });
const byId = validate({ params: params('id') });
const withId = (schema) => validate({ params: params('id'), body: schema });
const byNumber = validate({ params: params('number') });
const withNumber = (schema) => validate({ params: params('number'), body: schema });

/** Every admin route: allowed network, then a staff session, then an audit entry, then a permission. */
const admin = Router().use(adminIpGuard, requireStaff, auditTrail);
export default admin;

admin.get('/me', me)
  .post('/me/password', authLimiter, body(changePassword), user.changePassword)
  .get('/me/sessions', user.listSessions).delete('/me/sessions', user.revokeOthers).delete('/me/sessions/:id', byId, user.revokeSession)
  .post('/me/2fa/start', sys.begin2fa).post('/me/2fa/enable', authLimiter, body(v.enable2fa), sys.enable2fa).post('/me/2fa/disable', authLimiter, body(passwordOnly), sys.disable2fa)
  .get('/notifications', user.listNotifications).post('/notifications/read', user.readNotifications).post('/notifications/:id/read', byId, user.readNotifications);

admin.get('/dashboard', can('dashboard.view'), query(v.dashboard), s.dashboard);
admin.post('/uploads', can('products.manage', 'categories.manage', 'settings.manage'), images(10), c.uploadImages);

const products = can('products.manage');
admin.get('/products', products, query(v.productList), c.listProducts).get('/products/export', products, c.exportProducts)
  .post('/products/import', products, csvFile, c.importProducts).post('/products', products, body(v.product), c.createProduct)
  .get('/products/:id', products, byId, c.getProduct).put('/products/:id', products, withId(v.product), c.updateProduct)
  .patch('/products/:id/active', products, withId(v.active), c.setProductActive).delete('/products/:id', products, byId, c.deleteProduct);

const categories = can('categories.manage');
admin.get('/categories', can('categories.manage', 'products.manage', 'coupons.manage'), c.listCategories).post('/categories', categories, body(v.category), c.createCategory)
  .put('/categories/:id', categories, withId(v.category), c.updateCategory).delete('/categories/:id', categories, byId, c.deleteCategory);

const orders = can('orders.manage');
const ordersOrReturns = can('orders.manage', 'returns.manage');
admin.get('/orders', ordersOrReturns, query(v.orderList), s.listOrders).get('/orders/:number', ordersOrReturns, byNumber, s.getOrder)
  .post('/orders/:number/status', orders, withNumber(v.advance), s.advance).put('/orders/:number/shipment', orders, withNumber(v.shipment), s.setShipment)
  .post('/orders/:number/cancel', orders, withNumber(v.adminCancel), s.cancel).post('/orders/:number/cancellation', orders, withNumber(v.decision), s.decideCancellation)
  .post('/orders/:number/return', can('returns.manage'), withNumber(v.returnStep), s.handleReturn).post('/orders/:number/refund', can('returns.manage'), withNumber(v.refund), s.refund)
  .get('/orders/:number/invoice', ordersOrReturns, byNumber, s.invoice);
admin.get('/payments', orders, query(v.list), s.listPayments).post('/payments/:id/check', orders, byId, s.recheckPayment);

const customers = can('customers.manage');
admin.get('/customers', customers, query(v.customerList), s.listCustomers).get('/customers/:id', customers, byId, s.getCustomer).patch('/customers/:id/status', customers, withId(v.customerStatus), s.setCustomerStatus);

const coupons = can('coupons.manage');
admin.get('/coupons', coupons, query(v.list), c.listCoupons).post('/coupons', coupons, body(v.coupon), c.createCoupon).put('/coupons/:id', coupons, withId(v.coupon), c.updateCoupon).delete('/coupons/:id', coupons, byId, c.deleteCoupon);

const inventory = can('inventory.manage');
admin.get('/inventory', inventory, query(v.inventoryList), c.listInventory).get('/inventory/logs', inventory, query(v.inventoryLogs), c.inventoryLogs).get('/inventory/report', inventory, c.inventoryReport).post('/inventory/adjust', inventory, body(v.adjust), c.adjustStock);

const reviews = can('reviews.manage');
admin.get('/reviews', reviews, query(v.reviewList), c.listReviews).patch('/reviews/:id', reviews, withId(v.reviewStatus), c.setReviewStatus).delete('/reviews/:id', reviews, byId, c.deleteReview);

const support = can('support.manage');
admin.get('/support', support, query(v.ticketList), s.listTickets).get('/support/:id', support, byId, s.getTicket).post('/support/:id/reply', support, withId(reply), s.replyTicket).patch('/support/:id', support, withId(v.ticketUpdate), s.setTicketStatus);

const settings = can('settings.manage');
admin.get('/settings', settings, sys.readSettings).post('/settings/email/test', settings, sys.testEmail).put('/settings/:section', settings, sys.saveSettings);

const admins = can('admins.manage');
admin.get('/users', admins, sys.listAdmins).post('/users', admins, body(v.adminUser), sys.createAdmin).put('/users/:id', admins, withId(v.adminUserEdit), sys.updateAdmin).delete('/users/:id', admins, byId, sys.deleteAdmin);
admin.get('/roles', admins, sys.listRoles).post('/roles', admins, body(v.role), sys.createRole).put('/roles/:id', admins, withId(v.role), sys.updateRole).delete('/roles/:id', admins, byId, sys.deleteRole);
admin.get('/audit', can('audit.view'), query(v.auditList), sys.auditLogs);
