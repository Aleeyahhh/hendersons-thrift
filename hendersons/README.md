# Henderson's Thrift

A dreamy Y2K bubble-style online shop for thrifted vintage clothes, built with Node.js, Express, EJS and SQLite.

## Open it (easiest)

You need Node.js installed once (LTS version from https://nodejs.org).

- **Windows:** double-click `START-HERE-Windows.bat`
- **Mac:** double-click `START-HERE-Mac.command` (if macOS blocks it the first time: right-click it, choose Open, then Open again)
- **Linux:** run `./start-linux.sh`

The first run installs the shop (about a minute, needs internet). After that it starts in a few seconds and opens http://localhost:3000 in your browser by itself. Keep the black window open while you use the site; close it to stop the shop.

## Run it by hand

```bash
npm install
npm start
```

Then open http://localhost:3000. The first start creates `data/shop.db` with 12 sample outfits, two accounts and two promo codes. To wipe everything back to the sample data: `npm run reset`

## Pictures

Backgrounds are in `public/img/bg/`, product photos in `public/img/products/`. The sample product photos are low-resolution crops from a reference screenshot. Replace them with your own from Admin → Products → Edit before showing the site publicly.

## Demo logins

| Role | Email | Password |
|---|---|---|
| Admin | admin@hendersons.test | Admin@123 |
| Shopper | demo@hendersons.test | Demo@1234 |

Promo codes: `BUBBLES10` (10% off) and `THRIFTY20` (20% off). Payments are simulated; no card details are collected.

## What it does

- Shop with search, category, decade and price filters, sorting and pages
- Product pages with sizes, stock and a quantity picker
- Bag that works for guests and is saved to the account once you sign in
- Checkout for guests or members with promo codes, ₦3,500 delivery (free from ₦50,000) and 7.5% VAT, all worked out on the server
- Order confirmation, order history, profile and password change, favourites
- Admin: dashboard, products (with photo upload and stock per size), categories, order status, user roles

## Security basics included

bcrypt password hashing, parameterised SQL, escaped output, Content Security Policy and other headers through Helmet, CSRF tokens on every form, HttpOnly SameSite session cookies with a new session ID on sign-in, admin routes checked on the server, order pages hidden from anyone but their owner, sign-in lockout after 5 failed tries, and image uploads limited to JPG, PNG or WebP under 2 MB with random file names.
