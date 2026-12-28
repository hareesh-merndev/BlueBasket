# Testing

## Automated tests
Start MongoDB, then run `npm test`. The tests use a separate database, `shop_test`, which they **erase each time**. Set `TEST_MONGODB_URI` to use another address, and never point it at real data.

| File | Covers |
|---|---|
| `auth.test.js` | Registration, email links, lockout, refresh rotation and reuse, password reset, sessions, two-factor sign-in, injection and cross-site protection |
| `shop.test.js` | Search and filters, cart, coupons, tax, checkout, overselling, double clicks, variants, returns, replacements, reviews, support |
| `payment.test.js` | Callbacks, webhooks, forged and altered messages, wrong amounts, failures and retries, late and duplicate payments, refunds |
| `admin.test.js` | Every role against every area, products, stock history, CSV, categories, uploads, settings, dashboard figures |

Payment tests use `tests/fakePaytm.js`, a stand-in that signs messages with Paytm's own checksum library. The server can be pointed at it only when `NODE_ENV=test`.

## Paytm staging test
The stand-in cannot prove that Paytm accepts **your** account, so do this before going live. Paytm must be able to reach your webhook, so use a deployed copy or a tunnel, with `API_PUBLIC_URL` set to that address.

Use the test payment details from your Paytm dashboard, and check each result in the store and in Admin > Payments.

1. A successful payment: the order is Confirmed and Paid.
2. A failed payment, then Pay now: the second attempt succeeds and there is one order.
3. Cancel on Paytm's page: the order stays unpaid and can be retried.
4. Close the tab straight after paying: the order is still confirmed within a minute or so.
5. Leave an order unpaid past the time limit: it is cancelled and its stock returns.
6. Cancel a paid order: the refund goes from Pending to Success.
7. Return one item of several: only its share is refunded.

## By hand before a release
- Customer: register, confirm email, search, filter, cart as a guest, sign in, coupon, Cash on Delivery order, invoice, cancel.
- Admin: ship and deliver an order, edit a product, adjust stock, create a coupon, answer a ticket.
- Sign in as each role and check that only the right pages appear.
- Repeat the main pages on a phone.
