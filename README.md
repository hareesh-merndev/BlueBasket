# MERN store

An online shop with three parts:

| Folder | What it is | Local address |
|---|---|---|
| `client/` | Customer store (React, Vite, Redux Toolkit) | http://localhost:5173 |
| `admin/` | Admin dashboard, a separate app with its own sign-in | http://localhost:5174/admin/ |
| `server/` | REST API (Express, MongoDB) | http://localhost:5000/api |

## Run it on your computer

You need Node.js 20 or newer, and MongoDB running as a replica set. With Docker, `docker compose up -d` starts one. A free MongoDB Atlas cluster also works (see [docs/DATABASE.md](docs/DATABASE.md)).

```bash
npm install
npm run install:all
cp server/.env.example server/.env   # then fill in the three secrets, as the file explains
npm run seed                         # sample catalogue; prints the sign-in passwords once
npm run dev
```

On Windows Command Prompt, use `copy server\.env.example server\.env`.

Without SMTP settings, emails (including confirmation links) are printed in the API's terminal. Without Cloudinary settings, uploads are kept in `server/uploads` during development.

`npm run seed -- --reset` erases the development database and loads the samples again. It refuses to run in production.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | All three parts, with reload |
| `npm test` | API tests (see [docs/TESTING.md](docs/TESTING.md)) |
| `npm run build` | Production build of the store and admin, in `dist/` |
| `npm run create-admin --prefix server` | First Super Admin for a live site |

## Documentation

- [Deployment](docs/DEPLOYMENT.md), including Paytm, domain and environment variables
- [Production checklist](docs/PRODUCTION-CHECKLIST.md)
- [Database](docs/DATABASE.md)
- [API reference](docs/API.md)
- [Testing](docs/TESTING.md)

## How the important parts work

**Prices and stock.** The browser sends only product ids and quantities. `services/pricingService.js` works out every price, discount, tax and delivery charge from the database, and checkout stops if the total differs from what the customer saw. Stock is taken inside a database transaction when the order is placed, so two people cannot buy the last item. It goes back if the order is cancelled or not paid in time.

**Paytm.** An order becomes paid only after the server asks Paytm's Transaction Status API and the merchant, order number and amount all match. The browser, callback and webhook can only prompt that check. A payment that arrives twice, or after the order closed, is refunded automatically. See `services/paymentService.js`.

**Sign-in.** Short access tokens and rotating refresh tokens live in HTTP-only cookies, separate for customers and staff. Every request also checks that the session is still active, so blocking someone or signing out takes effect at once.

**Permissions.** Each admin route names the permission it needs in `server/routes/admin.js`. The dashboard hides what a person cannot use, but the API is what enforces it.

## Good to know

- Each order allows one return or replacement request, which can include several items.
- Price filters and price sorting use the normal selling price, not a temporary flash deal price.
- Product search matches parts of words and suits catalogues of some thousands of products. For much larger ones, move `searchFilter` in `catalogueController.js` to Atlas Search.
- Cash on Delivery refunds are sent by you, then recorded with the bank or UPI reference.
- The products, brands, prices and pictures in the sample data are invented.
