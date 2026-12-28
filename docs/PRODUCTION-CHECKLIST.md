# Production checklist

## Built in and tested
- [x] Prices, tax, stock and totals calculated on the server
- [x] Payments confirmed with Paytm from the server, matching merchant, order and amount
- [x] Safe against duplicate orders, duplicate payments and overselling
- [x] Hashed passwords, rotating sessions, account lockout, two-factor sign-in for staff
- [x] Permission checks on every admin route, with an activity log
- [x] Input validation, rate limits, security headers, cross-site request protection, checked uploads
- [x] Health check, structured logs, clean shutdown

## You need to do
**Accounts and keys**
- [ ] Atlas, Cloudinary, SMTP, Render and Vercel accounts, each with two-factor sign-in
- [ ] Every variable in `server/.env.example` set on Render, with new secrets used nowhere else
- [ ] `ENCRYPTION_KEY` saved in a password manager
- [ ] `npm run set-api` run and committed

**Payments**
- [ ] Paytm staging tests in TESTING.md passed
- [ ] Webhook address set in the Paytm dashboard
- [ ] Paytm business account activated, production keys set, one real payment and refund completed

**Store**
- [ ] Super Admin created with a strong password and two-factor sign-in; required for all staff
- [ ] Real products, photos, prices, stock and home page banners added (never the sample data)
- [ ] Name, logo, address, phone, state and delivery areas filled in
- [ ] A test email received, and SPF, DKIM and DMARC records set for the sending domain

**Legal, with professional advice**
- [ ] GST rates, GSTIN and invoice format approved by your accountant. Invoice numbers follow order numbers; ask if you need a consecutive series
- [ ] Privacy, terms, shipping and returns policies written and reviewed
- [ ] Contact and grievance details shown as Indian e-commerce rules require

**Operations**
- [ ] Atlas limited to Render's addresses, backups on, and one restore tried
- [ ] The address under Settings > Security matches your own IP
- [ ] Uptime monitor on `/api/health`, and someone who receives its alerts
- [ ] A full purchase, delivery and return completed on the live site
- [ ] Independent security review before significant sales
- [ ] A monthly reminder to run `npm audit` and update packages
