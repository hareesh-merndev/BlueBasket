# API reference

Base address: `/api`. Request rules are in `server/validators/`.

**Answers**
```json
{ "success": true, "message": "OK", "data": {}, "meta": { "page": 1, "limit": 20, "total": 42, "pages": 3 } }
{ "success": false, "code": "VALIDATION", "message": "Enter a valid email address", "details": [{ "field": "email", "message": "..." }] }
```
Status codes: 200, 201, 400 invalid, 401 not signed in, 403 not allowed, 404 not found, 409 conflict (for example out of stock), 429 too many requests, 502 payment gateway problem, 503 maintenance.

**Every POST, PUT, PATCH and DELETE needs the header `X-Requested-With: shop`** (protection against cross-site requests). Sign-in uses HTTP-only cookies. When an answer is 401, call the refresh route once and repeat the request.

## Customers
Access: P = public, C = signed-in customer.

| Method and path | Access | Purpose |
|---|---|---|
| POST `/auth/register`, `/auth/login`, `/auth/logout`, `/auth/refresh` | P | Account and session |
| GET `/auth/me` | P | Current customer, or null |
| POST `/auth/verify-email`, `/auth/forgot-password`, `/auth/reset-password` | P | Email links |
| POST `/auth/resend-verification` | C | New confirmation link |
| PATCH, DELETE `/users/me` | C | Edit profile, delete account |
| POST `/users/me/avatar` (form field `images`), `/users/me/password` | C | Photo, password |
| GET, DELETE `/users/me/sessions`; DELETE `/users/me/sessions/:id` | C | Devices |
| GET `/settings`, `/categories` | P | Store settings and category tree |
| GET `/products` | P | `q, category, brand, minPrice, maxPrice, rating, discount, inStock, collection, sort, page, limit, ids` |
| GET `/products/home`, `/products/suggest?q=`, `/products/recommended?ids=`, `/products/delivery?pincode=` | P | Home page, live search, suggestions, PIN check |
| GET `/products/:slug`, `/products/:slug/related` | P | Product page |
| POST `/cart/quote` | P | Price a basket: `items, couponCode, pincode, paymentMethod` |
| GET `/cart`; POST `/cart/items`, `/cart/merge`; PATCH, DELETE `/cart/items/:id`; POST, DELETE `/cart/coupon` | C | Cart |
| GET `/wishlist`; POST, DELETE `/wishlist/:productId`; POST `/wishlist/:productId/move-to-cart` | C | Wishlist |
| GET `/coupons` | P | Coupons shown to shoppers |
| GET, POST `/addresses`; PUT, DELETE `/addresses/:id` | C | Addresses |
| POST `/orders` | C | Place an order: `addressId, paymentMethod, expectedTotal, idempotencyKey`, optional `items, couponCode` |
| GET `/orders`, `/orders/:number`, `/orders/:number/invoice` | C | History, details, PDF |
| POST `/orders/:number/cancel`, `/orders/:number/return` | C | Cancel, return or replace |
| POST `/payments/paytm/start` | C | Returns the form to send to Paytm |
| GET `/payments`, `/payments/order/:number` | C | History; current state, checked with Paytm |
| POST `/payments/paytm/callback`, `/payments/paytm/webhook` | Paytm | Checksum required |
| GET `/reviews/product/:id` | P | Published reviews |
| POST `/reviews` (form, up to 4 `images`), `/reviews/:id/report` | C | Write, report |
| GET `/notifications`; POST `/notifications/read`, `/notifications/:id/read` | C | Notifications |
| POST `/support` | P | Contact form |
| GET `/support`, `/support/:id`; POST `/support/:id/reply`, `/support/:id/close` | C | Tickets |
| GET `/health`; `/sitemap.xml`, `/robots.txt` (no `/api`) | P | Monitoring, search engines |

## Staff
Sign in with POST `/auth/admin/login`. If the answer has `twoFactorRequired`, send its `challenge` and the `code` to POST `/auth/admin/2fa`. Also `/auth/admin/refresh` and `/auth/admin/logout`.

All paths below start with `/admin`. A Super Admin holds every permission.

| Path | Permission |
|---|---|
| `/me`, `/me/password`, `/me/sessions`, `/me/2fa/start`, `/me/2fa/enable`, `/me/2fa/disable`, `/notifications` | Any staff |
| GET `/dashboard?days=7,30,90 or 365` | `dashboard.view` |
| POST `/uploads` | products, categories or settings |
| `/products`, `/products/:id`, `/products/:id/active`, `/products/export`, `/products/import` | `products.manage` |
| `/categories`, `/categories/:id` | `categories.manage` |
| `/orders`, `/orders/:number`, `/orders/:number/invoice` (GET) | `orders.manage` or `returns.manage` |
| POST `/orders/:number/status`, `/cancel`, `/cancellation`; PUT `/shipment` | `orders.manage` |
| POST `/orders/:number/return`, `/refund` | `returns.manage` |
| GET `/payments`; POST `/payments/:id/check` | `orders.manage` |
| `/customers`, `/customers/:id`, PATCH `/customers/:id/status` | `customers.manage` |
| `/coupons`, `/coupons/:id` | `coupons.manage` |
| `/inventory`, `/inventory/logs`, `/inventory/report`, POST `/inventory/adjust` | `inventory.manage` |
| `/reviews`, `/reviews/:id` | `reviews.manage` |
| `/support`, `/support/:id`, `/support/:id/reply` | `support.manage` |
| GET `/settings`; PUT `/settings/:section`; POST `/settings/email/test` | `settings.manage` |
| `/users`, `/users/:id`, `/roles`, `/roles/:id` | `admins.manage` |
| GET `/audit` | `audit.view` |

## CSV import
Export first to get a file with the right columns. `sku, name, category, mrp, price` are required. `category` is the category's web address name, such as `smartphones`. Separate several image addresses with `|`. For variants, repeat the product row and fill in `variantSku, color, size, variantPrice, variantMrp, variantStock`. An existing SKU is updated, and rows with problems are reported by number.
