// Sign-in, registration, account page and wishlist.
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const cart = require('../lib/cart');
const { requireLogin, wantsJson, int, str, EMAIL, PHONE } = require('../lib/auth');

// SECURITY: password policy, at least 8 characters with a letter and a number
const strong = p => typeof p === 'string' && p.length >= 8 && p.length <= 72 && /[A-Za-z]/.test(p) && /\d/.test(p);

// SECURITY: temporary lockout after 5 failed sign-ins for the same email
const fails = new Map();
const LOCK_MS = 10 * 60 * 1000;
const locked = key => { const f = fails.get(key); return f && f.n >= 5 && Date.now() - f.at < LOCK_MS; };
const fail = key => { const f = fails.get(key); fails.set(key, { n: f && Date.now() - f.at < LOCK_MS ? f.n + 1 : 1, at: Date.now() }); };

function signIn(req, userId, cb) {
  // SECURITY: new session id on sign-in (stops session fixation); keep the guest bag and orders
  const keep = { cart: req.session.cart, guestOrders: req.session.guestOrders, promo: req.session.promo, returnTo: req.session.returnTo };
  req.session.regenerate(err => {
    if (err) return cb(err);
    Object.assign(req.session, keep, { userId });
    cart.mergeGuestCart(req);
    cb();
  });
}

router.get('/login', (req, res) => res.render('login', { v: {}, error: '' }));
router.post('/login', (req, res, next) => {
  const email = str(req.body.email, 120).toLowerCase(), pw = typeof req.body.password === 'string' ? req.body.password : '';
  const key = email + '|' + req.ip;
  if (locked(key)) return res.status(429).render('login', { v: { email }, error: 'Too many tries. Please wait 10 minutes and try again.' });
  const u = db.prepare('SELECT id, password_hash, role FROM users WHERE email = ?').get(email);
  if (!u || !bcrypt.compareSync(pw, u.password_hash)) {
    fail(key);
    return res.status(401).render('login', { v: { email }, error: 'That email and password don\'t match.' });
  }
  fails.delete(key);
  signIn(req, u.id, err => {
    if (err) return next(err);
    const to = req.session.returnTo || (u.role === 'admin' ? '/admin' : '/account');
    delete req.session.returnTo;
    req.session.flash = { type: 'ok', msg: 'Welcome back!' };
    res.redirect(to.startsWith('/') && !to.startsWith('//') ? to : '/account');
  });
});

router.get('/register', (req, res) => res.render('register', { v: {}, errors: {} }));
router.post('/register', (req, res, next) => {
  const v = { name: str(req.body.name, 80), email: str(req.body.email, 120).toLowerCase(), phone: str(req.body.phone, 20) };
  const pw = req.body.password, errors = {};
  if (v.name.length < 2) errors.name = 'Enter your name.';
  if (!EMAIL.test(v.email)) errors.email = 'Enter a valid email address.';
  else if (db.prepare('SELECT 1 FROM users WHERE email=?').get(v.email)) errors.email = 'An account with this email already exists.';
  if (v.phone && !PHONE.test(v.phone)) errors.phone = 'Enter a valid phone number.';
  if (!strong(pw)) errors.password = 'Use at least 8 characters, with a letter and a number.';
  else if (pw !== req.body.confirm) errors.confirm = "Passwords don't match.";
  if (Object.keys(errors).length) return res.status(422).render('register', { v, errors });
  const id = db.prepare('INSERT INTO users(name,email,phone,password_hash) VALUES (?,?,?,?)').run(v.name, v.email, v.phone, bcrypt.hashSync(pw, 10)).lastInsertRowid;
  signIn(req, id, err => {
    if (err) return next(err);
    req.session.flash = { type: 'ok', msg: `Welcome to Henderson's, ${v.name.split(' ')[0]}!` };
    res.redirect(req.session.cart && req.session.cart.length ? '/cart' : '/account');
  });
});

router.post('/logout', (req, res) => req.session.destroy(() => { res.clearCookie('ht.sid'); res.redirect('/'); }));

router.get('/account', requireLogin, (req, res) => {
  const uid = req.session.userId;
  const orders = db.prepare('SELECT o.*, (SELECT SUM(qty) FROM order_items WHERE order_id=o.id) pieces FROM orders o WHERE user_id=? ORDER BY id DESC').all(uid);
  const wish = db.prepare(`SELECT p.*, COALESCE((SELECT SUM(stock) FROM variants WHERE product_id=p.id),0) stock FROM wishlist w JOIN products p ON p.id=w.product_id WHERE w.user_id=? AND p.active=1`).all(uid);
  res.render('account', { orders, wish, errors: {}, tab: str(req.query.tab, 20) || 'orders' });
});
router.post('/account/profile', requireLogin, (req, res) => {
  const v = { name: str(req.body.name, 80), phone: str(req.body.phone, 20), address: str(req.body.address, 200), city: str(req.body.city, 80) };
  if (v.name.length < 2 || (v.phone && !PHONE.test(v.phone))) { req.session.flash = { type: 'err', msg: 'Check your name and phone number.' }; return res.redirect('/account?tab=profile'); }
  db.prepare('UPDATE users SET name=?, phone=?, address=?, city=? WHERE id=?').run(v.name, v.phone, v.address, v.city, req.session.userId);
  req.session.flash = { type: 'ok', msg: 'Profile saved' };
  res.redirect('/account?tab=profile');
});
router.post('/account/password', requireLogin, (req, res) => {
  const u = db.prepare('SELECT password_hash FROM users WHERE id=?').get(req.session.userId);
  let msg = '';
  if (!bcrypt.compareSync(String(req.body.current || ''), u.password_hash)) msg = 'Your current password is wrong.';
  else if (!strong(req.body.password)) msg = 'New password needs 8+ characters with a letter and a number.';
  else if (req.body.password !== req.body.confirm) msg = "New passwords don't match.";
  if (!msg) db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(req.body.password, 10), req.session.userId);
  req.session.flash = { type: msg ? 'err' : 'ok', msg: msg || 'Password changed' };
  res.redirect('/account?tab=profile');
});

router.post('/wishlist/:id', (req, res) => {
  if (!req.session.userId) {
    if (wantsJson(req)) return res.status(401).json({ ok: false, msg: 'Sign in to save favourites', login: true });
    return requireLogin(req, res, () => {});
  }
  const pid = int(req.params.id, 1, 1e9);
  if (!pid || !db.prepare('SELECT 1 FROM products WHERE id=?').get(pid)) return res.status(404).json({ ok: false, msg: 'Not found' });
  const has = db.prepare('SELECT 1 FROM wishlist WHERE user_id=? AND product_id=?').get(req.session.userId, pid);
  if (has) db.prepare('DELETE FROM wishlist WHERE user_id=? AND product_id=?').run(req.session.userId, pid);
  else db.prepare('INSERT INTO wishlist(user_id,product_id) VALUES (?,?)').run(req.session.userId, pid);
  if (wantsJson(req)) return res.json({ ok: true, on: !has, msg: has ? 'Removed from favourites' : 'Saved to favourites' });
  res.redirect(req.get('referer') || '/account?tab=wishlist');
});

module.exports = router;
