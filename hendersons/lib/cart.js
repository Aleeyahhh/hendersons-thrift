// Cart helpers: guests keep their cart in the session, signed-in users in the database.
const db = require('../db');

const VAT_RATE = 0.075;           // 7.5% Nigerian VAT
const DELIVERY_FEE = 350000;      // ₦3,500 in kobo
const FREE_DELIVERY_FROM = 5000000; // free delivery from ₦50,000 after discount

const itemSql = `SELECT v.id variant_id, v.size, v.stock, p.id product_id, p.name, p.slug, p.price, p.image
  FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ? AND p.active = 1`;

function rawLines(req) {
  if (req.session.userId) return db.prepare('SELECT variant_id, qty FROM cart_items WHERE user_id = ?').all(req.session.userId);
  return req.session.cart || [];
}

function getCart(req) {
  const items = [];
  for (const l of rawLines(req)) {
    const row = db.prepare(itemSql).get(l.variant_id);
    if (!row) continue;
    const qty = Math.min(l.qty, row.stock);
    items.push({ ...row, qty, wanted: l.qty, line: row.price * qty });
  }
  return items;
}

function cartCount(req) { return rawLines(req).reduce((a, l) => a + l.qty, 0); }

// Set the quantity of one variant (0 removes it). Quantity is capped by stock.
function setQty(req, variantId, qty, add = false) {
  const v = db.prepare(itemSql).get(variantId);
  if (!v) return { ok: false, msg: 'That item is no longer available.' };
  const current = rawLines(req).find(l => l.variant_id === variantId);
  let next = add ? (current ? current.qty : 0) + qty : qty;
  let msg = '';
  if (next > v.stock) { next = v.stock; msg = `Only ${v.stock} left in size ${v.size}.`; }
  if (req.session.userId) {
    if (next <= 0) db.prepare('DELETE FROM cart_items WHERE user_id=? AND variant_id=?').run(req.session.userId, variantId);
    else db.prepare('INSERT INTO cart_items(user_id,variant_id,qty) VALUES (?,?,?) ON CONFLICT(user_id,variant_id) DO UPDATE SET qty=excluded.qty').run(req.session.userId, variantId, next);
  } else {
    let c = (req.session.cart || []).filter(l => l.variant_id !== variantId);
    if (next > 0) c.push({ variant_id: variantId, qty: next });
    req.session.cart = c;
  }
  return { ok: v.stock > 0, msg: v.stock === 0 ? 'Sorry, that size is sold out.' : msg };
}

// On sign-in, move the guest cart into the user's saved cart.
function mergeGuestCart(req) {
  const guest = req.session.cart || [];
  req.session.cart = [];
  for (const l of guest) setQty(req, l.variant_id, l.qty, true);
}

function clearCart(req) {
  if (req.session.userId) db.prepare('DELETE FROM cart_items WHERE user_id=?').run(req.session.userId);
  req.session.cart = [];
}

function promoFor(code) {
  if (!code) return null;
  return db.prepare('SELECT code, percent FROM promos WHERE code = ? AND active = 1').get(String(code).trim().toUpperCase()) || null;
}

// All money is integer kobo; totals are always worked out here from database prices.
function totals(items, promo) {
  const subtotal = items.reduce((a, i) => a + i.line, 0);
  const discount = promo ? Math.round(subtotal * promo.percent / 100) : 0;
  const after = subtotal - discount;
  const delivery = !items.length || after >= FREE_DELIVERY_FROM ? 0 : DELIVERY_FEE;
  const vat = Math.round(after * VAT_RATE);
  return { subtotal, discount, delivery, vat, total: after + delivery + vat, freeFrom: FREE_DELIVERY_FROM, promo };
}

module.exports = { getCart, cartCount, setQty, mergeGuestCart, clearCart, promoFor, totals };
