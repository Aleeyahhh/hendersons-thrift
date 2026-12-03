// Storefront: home, shop, product pages, bag, checkout and orders.
const crypto = require('crypto');
const router = require('express').Router();
const db = require('../db');
const cart = require('../lib/cart');
const { wantsJson, int, str, EMAIL, PHONE } = require('../lib/auth');

const BASE = `SELECT p.*, c.name cat, c.slug catslug, c.colour,
  COALESCE((SELECT SUM(stock) FROM variants v WHERE v.product_id = p.id), 0) stock
  FROM products p LEFT JOIN categories c ON c.id = p.category_id`;
const favIds = req => req.session.userId ? db.prepare('SELECT product_id FROM wishlist WHERE user_id=?').all(req.session.userId).map(r => r.product_id) : [];

router.get('/', (req, res) => {
  const featured = db.prepare(`${BASE} WHERE p.active=1 AND p.featured=1 ORDER BY stock=0, p.id LIMIT 8`).all();
  const fresh = db.prepare(`${BASE} WHERE p.active=1 ORDER BY p.created_at DESC, p.id DESC LIMIT 4`).all();
  const counts = Object.fromEntries(db.prepare('SELECT category_id id, COUNT(*) n FROM products WHERE active=1 GROUP BY category_id').all().map(r => [r.id, r.n]));
  const total = db.prepare('SELECT COUNT(*) n FROM products WHERE active=1').get().n;
  res.render('home', { featured, fresh, counts, total, favs: favIds(req) });
});

router.get('/shop', (req, res) => {
  const q = str(req.query.q, 60), cat = str(req.query.cat, 40), decade = str(req.query.decade, 10);
  const min = int(req.query.min, 0, 10000000), max = int(req.query.max, 0, 10000000);
  const sorts = { new: 'p.created_at DESC, p.id DESC', 'price-asc': 'p.price ASC', 'price-desc': 'p.price DESC', name: 'p.name COLLATE NOCASE ASC' };
  const sort = sorts[req.query.sort] ? req.query.sort : 'new';
  const where = ['p.active = 1'], args = [];
  // SECURITY: every value goes in as a bound parameter, never into the SQL string
  if (q) { where.push('(p.name LIKE ? OR p.description LIKE ? OR c.name LIKE ?)'); const like = '%' + q.replace(/[%_]/g, '') + '%'; args.push(like, like, like); }
  if (cat) { where.push('c.slug = ?'); args.push(cat); }
  if (decade) { where.push('p.decade = ?'); args.push(decade); }
  if (min !== null) { where.push('p.price >= ?'); args.push(min * 100); }
  if (max !== null) { where.push('p.price <= ?'); args.push(max * 100); }
  const total = db.prepare(`SELECT COUNT(*) n FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE ${where.join(' AND ')}`).get(...args).n;
  const per = 12, pages = Math.max(1, Math.ceil(total / per)), page = Math.min(int(req.query.page, 1, 999) || 1, pages);
  const products = db.prepare(`${BASE} WHERE ${where.join(' AND ')} ORDER BY stock = 0, ${sorts[sort]} LIMIT ? OFFSET ?`).all(...args, per, (page - 1) * per);
  const decades = db.prepare("SELECT DISTINCT decade FROM products WHERE active=1 AND decade<>'' ORDER BY decade='2000s', decade").all().map(r => r.decade);
  res.render('shop', { products, total, page, pages, f: { q, cat, decade, min, max, sort }, decades, favs: favIds(req) });
});

router.get('/product/:slug', (req, res, next) => {
  const p = db.prepare(`${BASE} WHERE p.slug = ? AND p.active = 1`).get(String(req.params.slug));
  if (!p) return next();
  const variants = db.prepare('SELECT * FROM variants WHERE product_id=? ORDER BY id').all(p.id);
  const related = db.prepare(`${BASE} WHERE p.active=1 AND p.category_id=? AND p.id<>? ORDER BY stock=0, RANDOM() LIMIT 4`).all(p.category_id, p.id);
  res.render('product', { p, variants, related, favs: favIds(req) });
});

// Bag
const reply = (req, res, ok, msg, back) => {
  if (wantsJson(req)) return res.json({ ok, msg, count: cart.cartCount(req) });
  req.session.flash = { type: ok ? 'ok' : 'err', msg };
  res.redirect(back);
};
router.post('/cart/add', (req, res) => {
  const v = int(req.body.variant_id, 1, 1e9), qty = int(req.body.qty, 1, 20);
  if (!v || !qty) return reply(req, res, false, 'Pick a size and a quantity between 1 and 20.', req.get('referer') || '/shop');
  const r = cart.setQty(req, v, qty, true);
  reply(req, res, r.ok, r.ok ? (r.msg || 'Added to your bag') : r.msg, req.get('referer') || '/cart');
});
router.post('/cart/update', (req, res) => {
  const v = int(req.body.variant_id, 1, 1e9), qty = int(req.body.qty, 0, 20);
  if (!v || qty === null) return reply(req, res, false, 'Quantity must be a whole number from 0 to 20.', '/cart');
  const r = cart.setQty(req, v, qty);
  reply(req, res, true, qty === 0 ? 'Removed from your bag' : (r.msg || 'Bag updated'), '/cart');
});
router.post('/cart/promo', (req, res) => {
  if (req.body.remove) { req.session.promo = null; return reply(req, res, true, 'Promo code removed', '/cart'); }
  const p = cart.promoFor(str(req.body.code, 20));
  req.session.promo = p ? p.code : null;
  reply(req, res, !!p, p ? `${p.code} applied: ${p.percent}% off` : "That code isn't valid", '/cart');
});
router.get('/cart', (req, res) => {
  const items = cart.getCart(req);
  res.render('cart', { items, t: cart.totals(items, cart.promoFor(req.session.promo)) });
});
router.get('/cart/summary.json', (req, res) => {
  const items = cart.getCart(req);
  res.json({ count: cart.cartCount(req), t: cart.totals(items, cart.promoFor(req.session.promo)) });
});

// Checkout
router.get('/checkout', (req, res) => {
  const items = cart.getCart(req);
  if (!items.length) return res.redirect('/cart');
  const u = res.locals.user || {};
  res.render('checkout', { items, t: cart.totals(items, cart.promoFor(req.session.promo)), v: { name: u.name, email: u.email, phone: u.phone, address: u.address, city: u.city, payment: 'card' }, errors: {} });
});
router.post('/checkout', (req, res) => {
  const items = cart.getCart(req);
  if (!items.length) return res.redirect('/cart');
  const v = { name: str(req.body.name, 80), email: str(req.body.email, 120).toLowerCase(), phone: str(req.body.phone, 20), address: str(req.body.address, 200), city: str(req.body.city, 80), notes: str(req.body.notes, 300), payment: str(req.body.payment, 20) };
  const errors = {};
  if (v.name.length < 2) errors.name = 'Enter your full name.';
  if (!EMAIL.test(v.email)) errors.email = 'Enter a valid email address.';
  if (!PHONE.test(v.phone)) errors.phone = 'Enter a valid phone number.';
  if (v.address.length < 5) errors.address = 'Enter your street address.';
  if (v.city.length < 2) errors.city = 'Enter your city or state.';
  if (!['card', 'transfer', 'delivery'].includes(v.payment)) errors.payment = 'Choose how you want to pay.';
  const short = items.find(i => i.stock === 0 || i.wanted > i.stock);
  if (short) {
    if (short.stock === 0) cart.setQty(req, short.variant_id, 0); else cart.setQty(req, short.variant_id, short.stock);
    req.session.flash = { type: 'err', msg: `${short.name} (${short.size}) just sold out or dropped in stock. We've updated your bag.` };
    return res.redirect('/cart');
  }
  const t = cart.totals(items, cart.promoFor(req.session.promo));
  if (Object.keys(errors).length) return res.status(422).render('checkout', { items, t, v, errors });

  // Prices come from the database, and stock is reduced inside one transaction
  const ref = 'HT-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  try {
    const orderId = db.transaction(() => {
      for (const i of items) {
        const r = db.prepare('UPDATE variants SET stock = stock - ? WHERE id = ? AND stock >= ?').run(i.qty, i.variant_id, i.qty);
        if (r.changes !== 1) throw new Error('STOCK');
      }
      const id = db.prepare(`INSERT INTO orders(ref,user_id,name,email,phone,address,city,notes,subtotal,discount,delivery,vat,total,promo,payment,status)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(ref, req.session.userId || null, v.name, v.email, v.phone, v.address, v.city, v.notes,
        t.subtotal, t.discount, t.delivery, t.vat, t.total, t.promo ? t.promo.code : '', v.payment, v.payment === 'delivery' ? 'Pending' : 'Paid').lastInsertRowid;
      const add = db.prepare('INSERT INTO order_items(order_id,product_id,variant_id,name,size,price,qty) VALUES (?,?,?,?,?,?,?)');
      for (const i of items) add.run(id, i.product_id, i.variant_id, i.name, i.size, i.price, i.qty);
      return id;
    })();
    cart.clearCart(req);
    req.session.promo = null;
    req.session.guestOrders = [...(req.session.guestOrders || []), orderId];
    res.redirect('/orders/' + ref);
  } catch (e) {
    if (e.message !== 'STOCK') throw e;
    req.session.flash = { type: 'err', msg: 'Someone just bought one of your pieces. Please check your bag.' };
    res.redirect('/cart');
  }
});

// SECURITY: an order is only shown to its owner, the guest who placed it, or an admin
router.get('/orders/:ref', (req, res, next) => {
  const o = db.prepare('SELECT * FROM orders WHERE ref = ?').get(String(req.params.ref));
  if (!o) return next();
  const u = res.locals.user;
  const allowed = (u && (u.role === 'admin' || o.user_id === u.id)) || (req.session.guestOrders || []).includes(o.id);
  if (!allowed) return next(); // answer 404 so order references can't be probed
  const items = db.prepare('SELECT oi.*, p.image, p.slug FROM order_items oi LEFT JOIN products p ON p.id=oi.product_id WHERE order_id=?').all(o.id);
  res.render('order', { o, items });
});

module.exports = router;
