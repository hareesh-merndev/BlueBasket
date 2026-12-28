import { Router } from 'express';
import * as auth from '../controllers/authController.js';
import * as user from '../controllers/userController.js';
import * as cat from '../controllers/catalogueController.js';
import * as cart from '../controllers/cartController.js';
import * as order from '../controllers/orderController.js';
import * as eng from '../controllers/engagementController.js';
import { adminIpGuard, optionalCustomer, requireCustomer } from '../middleware/auth.js';
import { authLimiter, formLimiter } from '../middleware/security.js';
import { images, maintenanceGuard, validate } from '../middleware/common.js';
import * as v from '../validators/shop.js';
import { params } from '../validators/shared.js';

const body = (schema) => validate({ body: schema });
const query = (schema) => validate({ query: schema });
const byId = validate({ params: params('id') });
const both = (schema, ...names) => validate({ params: params(...names), body: schema });
const router = () => Router();

/* /api/auth */
export const authRoutes = router()
  .post('/register', maintenanceGuard, authLimiter, body(v.register), auth.register)
  .post('/login', authLimiter, body(v.login), auth.login)
  .post('/refresh', auth.refresh('customer'))
  .post('/logout', auth.logout('customer'))
  .get('/me', optionalCustomer, auth.me)
  .post('/verify-email', authLimiter, body(v.tokenBody), auth.verifyEmail)
  .post('/resend-verification', authLimiter, requireCustomer, auth.resendVerification)
  .post('/forgot-password', authLimiter, body(v.emailBody), auth.forgotPassword)
  .post('/reset-password', authLimiter, body(v.reset), auth.resetPassword)
  .post('/admin/login', adminIpGuard, authLimiter, body(v.login), auth.adminLogin)
  .post('/admin/2fa', adminIpGuard, authLimiter, body(v.twoFactor), auth.adminTwoFactor)
  .post('/admin/refresh', adminIpGuard, auth.refresh('admin'))
  .post('/admin/logout', auth.logout('admin'));

/* /api/users */
export const userRoutes = router().use(requireCustomer)
  .patch('/me', body(v.profile), user.updateProfile)
  .post('/me/avatar', images(1), user.uploadAvatar)
  .post('/me/password', authLimiter, body(v.changePassword), user.changePassword)
  .delete('/me', authLimiter, body(v.passwordOnly), user.deleteAccount)
  .get('/me/sessions', user.listSessions)
  .delete('/me/sessions', user.revokeOthers)
  .delete('/me/sessions/:id', byId, user.revokeSession);

/* catalogue */
export const productRoutes = router()
  .get('/', query(v.productList), cat.listProducts)
  .get('/home', cat.home)
  .get('/suggest', query(v.suggest), cat.suggestProducts)
  .get('/recommended', query(v.productList.pick({ ids: true })), cat.recommended)
  .get('/delivery', query(v.pinQuery), cat.checkDelivery)
  .get('/:slug', validate({ params: params('slug') }), cat.getProduct)
  .get('/:slug/related', validate({ params: params('slug') }), cat.relatedProducts);
export const categoryRoutes = router().get('/', cat.categoryTree);

/* /api/cart, /api/wishlist, /api/coupons */
export const cartRoutes = router()
  .post('/quote', optionalCustomer, body(v.quoteBody), cart.getQuote)
  .use(requireCustomer)
  .get('/', cart.getCart)
  .post('/items', body(v.cartItem), cart.addItem)
  .patch('/items/:id', both(v.cartQty, 'id'), cart.updateItem)
  .delete('/items/:id', byId, cart.removeItem)
  .post('/merge', body(v.cartMerge), cart.mergeCart)
  .post('/coupon', authLimiter, body(v.couponCode), cart.applyCoupon)
  .delete('/coupon', cart.removeCoupon);
export const wishlistRoutes = router().use(requireCustomer)
  .get('/', cart.getWishlist)
  .post('/:id', byId, cart.addWish)
  .delete('/:id', byId, cart.removeWish)
  .post('/:id/move-to-cart', byId, cart.moveToCart);
export const couponRoutes = router().get('/', optionalCustomer, cart.listCoupons);

/* /api/orders and /api/payments */
const byNumber = validate({ params: params('number') });
export const orderRoutes = router().use(requireCustomer)
  .post('/', body(v.placeOrder), order.createOrder)
  .get('/', query(v.orderList), order.listOrders)
  .get('/:number', byNumber, order.getOrder)
  .post('/:number/cancel', both(v.reason, 'number'), order.cancelOrder)
  .post('/:number/return', both(v.returnBody, 'number'), order.requestReturn)
  .get('/:number/invoice', byNumber, order.invoice);
export const paymentRoutes = router()
  .post('/paytm/callback', order.paytmCallback)
  .post('/paytm/webhook', order.paytmWebhook)
  .use(maintenanceGuard, requireCustomer)
  .get('/', query(v.orderList), order.paymentHistory)
  .post('/paytm/start', body(v.startPayment), order.paytmStart)
  .get('/order/:number', byNumber, order.paymentStatus);

/* everything else for customers */
export const reviewRoutes = router()
  .get('/product/:id', optionalCustomer, validate({ params: params('id'), query: v.orderList }), eng.productReviews)
  .use(requireCustomer)
  .post('/', formLimiter, images(4), body(v.review), eng.saveReview)
  .post('/:id/report', formLimiter, both(v.reason, 'id'), eng.reportReview);
export const addressRoutes = router().use(requireCustomer)
  .get('/', user.listAddresses)
  .post('/', body(v.address), user.addAddress)
  .put('/:id', both(v.address, 'id'), user.updateAddress)
  .delete('/:id', byId, user.deleteAddress);
export const notificationRoutes = router().use(requireCustomer)
  .get('/', user.listNotifications)
  .post('/read', user.readNotifications)
  .post('/:id/read', byId, user.readNotifications);
export const supportRoutes = router()
  .post('/', formLimiter, optionalCustomer, body(v.contact), eng.createTicket)
  .use(requireCustomer)
  .get('/', query(v.orderList), eng.myTickets)
  .get('/:id', byId, eng.myTicket)
  .post('/:id/reply', both(v.reply, 'id'), eng.replyTicket)
  .post('/:id/close', byId, eng.closeTicket);
