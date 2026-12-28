# Database

MongoDB must run as a **replica set**, because placing, paying and cancelling orders use transactions. Atlas always is one. The API refuses to start otherwise.

## MongoDB Atlas
1. Create a cluster in a region near your API server.
2. Database Access: add a user with the `readWrite` role on your store's database only.
3. Network Access: add the outbound IP addresses shown in Render's dashboard. Avoid `0.0.0.0/0` on a live store.
4. Connect > Drivers: copy the address and add a database name, for example `mongodb+srv://user:password@cluster.example.mongodb.net/shop?retryWrites=true&w=majority`. Special characters in the password must be URL-encoded.

## On your computer
`docker compose up -d`, then `MONGODB_URI=mongodb://127.0.0.1:27017/shop?replicaSet=rs0`. Without Docker, start `mongod --replSet rs0` and run `rs.initiate()` once in `mongosh`.

## Collections

| Model | Holds |
|---|---|
| User | Customers and staff, hashed passwords, encrypted two-factor secret |
| Session | One per signed-in device, with hashed refresh tokens; removed when expired |
| AdminRole, AdminPermission | Staff roles and the permissions they can hold |
| Category | Nested to any depth through `parent` and `ancestors` |
| Product | Prices, variants, stock, specifications, `categoryPath` for fast category pages |
| Cart, Wishlist, Address | One customer's saved items and addresses |
| Coupon | Rules, limits, chosen customers and categories |
| Order | A full copy of items, prices and address at the time of purchase, plus the timeline |
| Payment | One per payment attempt, with its events and refunds |
| Review | One per customer per product, with moderation status |
| InventoryLog | Every stock movement and its reason |
| Notification | In-app messages; removed after 180 days |
| SupportTicket | The conversation with a customer |
| StoreSettings | One document; the SMTP password is encrypted |
| AuditLog | Sign-ins and admin changes |

Indexes are defined in the models and created when the API starts.

## Backups
- Use an Atlas tier with cloud backup. Keep daily copies for at least 7 days and monthly copies as long as your accountant needs order records.
- Turn on point-in-time recovery once you take real orders.
- Restore a backup into a test cluster every few months, so you know it works.
- Store `ENCRYPTION_KEY` separately in a password manager.
