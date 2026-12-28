# Deployment

The store and admin are hosted together on Vercel, the API on Render, data on MongoDB Atlas and images on Cloudinary. Vercel forwards `/api` to Render, so visitors only ever see your own domain. That keeps sign-in cookies first-party, which browsers such as Safari require.

```
yourstore.com          -> store   (Vercel)
yourstore.com/admin    -> admin   (Vercel)
yourstore.com/api/...  -> API     (Vercel forwards to Render)
```

Put the project in a private Git repository first. `.gitignore` keeps `.env` files out.

## 1. MongoDB Atlas
Follow [DATABASE.md](DATABASE.md) and copy the connection string.

## 2. Cloudinary
Create an account and copy the cloud name, API key and API secret. Uploads are switched off in production without them, because Render's disk is cleared on every deploy.

## 3. API on Render
1. New > Blueprint, and choose the repository. Render reads `render.yaml`.
2. Fill in the values it asks for:

| Variable | Value |
|---|---|
| `MONGODB_URI` | From Atlas |
| `ENCRYPTION_KEY` | Run `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Keep a safe copy: without it, the saved SMTP password and two-factor setups cannot be read |
| `CLIENT_URL` | `https://yourstore.com` |
| `ADMIN_URL` | `https://yourstore.com/admin` |
| `API_PUBLIC_URL` | `https://yourstore.com` (Paytm sends customers back here) |
| `CLOUDINARY_*`, `SMTP_*`, `MAIL_FROM` | From those services |
| `PAYTM_*` | From your Paytm dashboard |

3. When it is live, open `https://<name>.onrender.com/api/health`. It should answer `"success": true`.

Use an instance type that does not sleep. A sleeping server makes the first visitor wait, delays payment webhooks and pauses the job that closes unpaid orders. Railway also works: set the root folder to `server`, the start command to `npm start`, and add the same variables.

## 4. Store and admin on Vercel
1. Point the project at your API, then commit: `npm run set-api -- https://<name>.onrender.com`
2. Import the repository in Vercel. Leave the root folder as it is; `vercel.json` has the build settings, page rewrites and security headers.
3. No environment variables are needed.

## 5. Domain and HTTPS
Add your domain in Vercel and set the DNS records it shows. HTTPS certificates are automatic. If the domain changes, update the three addresses on Render.

To try everything before buying a domain, use the `https://<project>.vercel.app` address in those variables.

## 6. First administrator
From your computer, in `server/`, with `MONGODB_URI` in `.env` set to the live database for this one step:

```bash
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='a long password 1' ADMIN_NAME='Your Name' npm run create-admin
```

(In PowerShell, set each one first, for example `$env:ADMIN_EMAIL="you@example.com"`.) Put your development address back in `.env` afterwards. Then sign in at `/admin` and turn on two-factor authentication under My account.

## 7. Check the visitor address
Open Admin > Settings > Security. It shows the IP address the server sees for you. Compare it with a "what is my IP" site. If they differ, raise `TRUST_PROXY` on Render by one, redeploy and check again. Rate limits, sign-in logs and the admin IP list depend on this. Do not set it higher than needed, because visitors could then fake their address.

The IP list is an extra barrier, not a replacement for strong passwords and two-factor sign-in.

## 8. Paytm
1. Get test credentials from the Paytm dashboard. Set `PAYTM_STAGING_MID` and `PAYTM_STAGING_KEY` on Render. The website name defaults to `WEBSTAGING`.
2. Admin > Settings > Payments: choose Staging, turn on Paytm and save.
3. In the Paytm dashboard, set the payment and refund webhook address to `https://yourstore.com/api/payments/paytm/webhook`. The page above shows it too.
4. Run the staging tests in [TESTING.md](TESTING.md).
5. Once Paytm activates your account, set the `PAYTM_PRODUCTION_*` values, switch the environment to Production and make one small real payment and refund.

The server uses `securestage.paytmpayments.com` and `secure.paytmpayments.com`. If Paytm gives your account other hosts, change `HOSTS` in `server/services/paytmClient.js` and `form-action` in `vercel.json`.

## Logs and backups
- The API writes structured logs to Render's log view, without cookies or passwords. Connect a log service if you need to keep them longer.
- Point an uptime monitor at `/api/health`.
- Backups are covered in [DATABASE.md](DATABASE.md).

## Updating
Run `npm test`, push, and both hosts deploy. To undo a release, redeploy the previous version on each host. The API shuts down cleanly, finishing requests in progress.
