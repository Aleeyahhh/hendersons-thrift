// Admin area: dashboard, products, categories, orders and users. Every route needs the admin role.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const router = require('express').Router();
const multer = require('multer');
const db = require('../db');
const { requireAdmin, int, str } = require('../lib/auth');

router.use(requireAdmin);

// SECURITY: image uploads limited to 2 MB jpg/png/webp, renamed to random names
const dir = path.join(__dirname, '..', 'public', 'uploads');
fs.mkdirSync(dir, { recursive: true });
const TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const upload = multer({
  storage: multer.diskStorage({ destination: dir, filename: (req, f, cb) => cb(null, crypto.randomBytes(12).toString('hex') + TYPES[f.mimetype]) }),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (req, f, cb) => TYPES[f.mimetype] ? cb(null, true) : cb(Object.assign(new Error('type'), { code: 'BAD_TYPE' }))
}).single('image');
const withUpload = (req, res, next) => upload(req, res, err => {
  if (err) { req.uploadError = err.code === 'LIMIT_FILE_SIZE' ? 'Image must be under 2 MB.' : err.code === 'BAD_TYPE' ? 'Only JPG, PNG or WebP images are allowed.' : 'Image upload failed.'; req.body = req.body || {}; }
  req.app.locals.csrfCheck(req, res, next);
});
const STATUSES = ['Pending', 'Paid', 'Shipped', 'Delivered', 'Cancelled'];
const flash = (req, type, msg) => { req.session.flash = { type, msg }; };

router.get('/', (req, res) => {
  const s = {
    orders: db.prepare('SELECT COUNT(*) n FROM orders').get().n,
    revenue: db.prepare("SELECT COALESCE(SUM(total),0) n FROM orders WHERE status<>'Cancelled'").get().n,
    products: db.prepare('SELECT COUNT(*) n FROM products WHERE active=1').get().n,
    users: db.prepare('SELECT COUNT(*) n FROM users').get().n
  };
  const recent = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 6').all();
  const low = db.prepare('SELECT v.size, v.stock, p.name, p.id FROM variants v JOIN products p ON p.id=v.product_id WHERE p.active=1 AND v.stock<=1 ORDER BY v.stock, p.name LIMIT 8').all();
  const byStatus = db.prepare('SELECT status, COUNT(*) n FROM orders GROUP BY status').all();
  res.render('admin/dashboard', { s, recent, low, byStatus, STATUSES });
});

// Products
router.get('/products', (req, res) => {
  const products = db.prepare(`SELECT p.*, c.name cat, COALESCE((SELECT SUM(stock) FROM variants WHERE product_id=p.id),0) stock,
    (SELECT GROUP_CONCAT(size||':'||stock, ', ') FROM variants WHERE product_id=p.id) sizes FROM products p LEFT JOIN categories c ON c.id=p.category_id ORDER BY p.active DESC, p.id DESC`).all();
  res.render('admin/products', { products });
});
const blank = { name: '', category_id: '', price: '', decade: '', grade: 'A', description: '', featured: 0, sizes: 'S:1, M:1' };
router.get('/products/new', (req, res) => res.render('admin/product-form', { p: blank, errors: {} }));
router.get('/products/:id/edit', (req, res, next) => {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(int(req.params.id, 1, 1e9));
  if (!p) return next();
  p.sizes = db.prepare('SELECT size, stock FROM variants WHERE product_id=? ORDER BY id').all(p.id).map(v => `${v.size}:${v.stock}`).join(', ');
  p.price = p.price / 100;
  res.render('admin/product-form', { p, errors: {} });
});

function readProduct(req) {
  const v = { name: str(req.body.name, 80), category_id: int(req.body.category_id, 1, 1e9), price: Number(req.body.price), decade: str(req.body.decade, 10),
    grade: ['A', 'B', 'C'].includes(req.body.grade) ? req.body.grade : 'A', description: str(req.body.description, 1000), featured: req.body.featured ? 1 : 0, sizes: str(req.body.sizes, 300) };
  const errors = {};
  if (v.name.length < 2) errors.name = 'Name is required.';
  if (!v.category_id) errors.category_id = 'Choose a category.';
  if (!Number.isFinite(v.price) || v.price < 0 || v.price > 10000000) errors.price = 'Enter a price in naira.';
  const sizes = [];
  for (const part of v.sizes.split(',').map(s => s.trim()).filter(Boolean)) {
    const m = part.match(/^([A-Za-z0-9 ]{1,12}):\s*(\d{1,3})$/);
    if (!m) { errors.sizes = 'Write sizes like S:1, M:2 (size, colon, stock).'; break; }
    sizes.push({ size: m[1].trim(), stock: +m[2] });
  }
  if (!sizes.length && !errors.sizes) errors.sizes = 'Add at least one size.';
  if (req.uploadError) errors.image = req.uploadError;
  return { v, sizes, errors };
}
const slugify = (name, id) => {
  let s = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item', n = 1, base = s;
  while (db.prepare('SELECT 1 FROM products WHERE slug=? AND id<>?').get(s, id || 0)) s = `${base}-${++n}`;
  return s;
};
function saveVariants(pid, sizes) {
  const keep = sizes.map(s => s.size);
  db.prepare(`DELETE FROM variants WHERE product_id=? AND size NOT IN (${keep.map(() => '?').join(',')})`).run(pid, ...keep);
  const up = db.prepare('INSERT INTO variants(product_id,size,stock) VALUES (?,?,?) ON CONFLICT(product_id,size) DO UPDATE SET stock=excluded.stock');
  for (const s of sizes) up.run(pid, s.size, s.stock);
}
router.post('/products', withUpload, (req, res) => {
  const { v, sizes, errors } = readProduct(req);
  if (Object.keys(errors).length) return res.status(422).render('admin/product-form', { p: v, errors });
  const image = req.file ? '/uploads/' + req.file.filename : '/img/placeholder.svg';
  db.transaction(() => {
    const id = db.prepare('INSERT INTO products(category_id,name,slug,description,price,decade,grade,image,featured) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(v.category_id, v.name, slugify(v.name), v.description, Math.round(v.price * 100), v.decade, v.grade, image, v.featured).lastInsertRowid;
    saveVariants(id, sizes);
  })();
  flash(req, 'ok', `${v.name} added to the rail`);
  res.redirect('/admin/products');
});
router.post('/products/:id', withUpload, (req, res, next) => {
  const id = int(req.params.id, 1, 1e9), old = id && db.prepare('SELECT * FROM products WHERE id=?').get(id);
  if (!old) return next();
  const { v, sizes, errors } = readProduct(req);
  if (Object.keys(errors).length) return res.status(422).render('admin/product-form', { p: { ...v, id, image: old.image }, errors });
  db.transaction(() => {
    db.prepare('UPDATE products SET category_id=?,name=?,slug=?,description=?,price=?,decade=?,grade=?,featured=?,image=? WHERE id=?')
      .run(v.category_id, v.name, slugify(v.name, id), v.description, Math.round(v.price * 100), v.decade, v.grade, v.featured, req.file ? '/uploads/' + req.file.filename : old.image, id);
    saveVariants(id, sizes);
  })();
  flash(req, 'ok', `${v.name} saved`);
  res.redirect('/admin/products');
});
router.post('/products/:id/toggle', (req, res) => {
  const id = int(req.params.id, 1, 1e9);
  db.prepare('UPDATE products SET active = 1 - active WHERE id=?').run(id);
  flash(req, 'ok', 'Product visibility updated');
  res.redirect('/admin/products');
});
router.post('/products/:id/delete', (req, res) => {
  const id = int(req.params.id, 1, 1e9);
  const sold = db.prepare('SELECT 1 FROM order_items WHERE product_id=?').get(id);
  if (sold) { db.prepare('UPDATE products SET active=0 WHERE id=?').run(id); flash(req, 'ok', 'This piece has orders, so it was hidden instead of deleted.'); }
  else { db.prepare('DELETE FROM products WHERE id=?').run(id); flash(req, 'ok', 'Product deleted'); }
  res.redirect('/admin/products');
});

// Categories
router.get('/categories', (req, res) => {
  const cats = db.prepare('SELECT c.*, (SELECT COUNT(*) FROM products WHERE category_id=c.id) n FROM categories c ORDER BY c.id').all();
  res.render('admin/categories', { cats });
});
router.post('/categories', (req, res) => {
  const name = str(req.body.name, 40), colour = ['orchids','plumeria','glitter-bubbles','sparkle-pink','spray-flowers','meadow-bubbles','sunny-bubbles','blue-swirl','halftone-flowers','pastel-swirls','grid-glow','baroque'].includes(req.body.colour) ? req.body.colour : 'halftone-flowers';
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (name.length < 2 || !slug) flash(req, 'err', 'Category name is too short.');
  else if (db.prepare('SELECT 1 FROM categories WHERE name=? OR slug=?').get(name, slug)) flash(req, 'err', 'That category already exists.');
  else { db.prepare('INSERT INTO categories(name,slug,colour) VALUES (?,?,?)').run(name, slug, colour); flash(req, 'ok', `${name} added`); }
  res.redirect('/admin/categories');
});
router.post('/categories/:id/delete', (req, res) => {
  db.prepare('DELETE FROM categories WHERE id=?').run(int(req.params.id, 1, 1e9));
  flash(req, 'ok', 'Category deleted. Its products are now uncategorised.');
  res.redirect('/admin/categories');
});

// Orders
router.get('/orders', (req, res) => {
  const status = STATUSES.includes(req.query.status) ? req.query.status : '';
  const orders = db.prepare(`SELECT o.*, (SELECT SUM(qty) FROM order_items WHERE order_id=o.id) pieces FROM orders o ${status ? 'WHERE status=?' : ''} ORDER BY id DESC`).all(...(status ? [status] : []));
  res.render('admin/orders', { orders, status, STATUSES });
});
router.post('/orders/:id/status', (req, res) => {
  const id = int(req.params.id, 1, 1e9), next = req.body.status;
  const o = id && db.prepare('SELECT * FROM orders WHERE id=?').get(id);
  if (!o || !STATUSES.includes(next)) { flash(req, 'err', 'Invalid status.'); return res.redirect('/admin/orders'); }
  db.transaction(() => {
    // Cancelling puts the pieces back on the rail; un-cancelling takes them off again
    if (next === 'Cancelled' && o.status !== 'Cancelled') for (const i of db.prepare('SELECT * FROM order_items WHERE order_id=?').all(id)) if (i.variant_id) db.prepare('UPDATE variants SET stock=stock+? WHERE id=?').run(i.qty, i.variant_id);
    if (o.status === 'Cancelled' && next !== 'Cancelled') for (const i of db.prepare('SELECT * FROM order_items WHERE order_id=?').all(id)) if (i.variant_id) db.prepare('UPDATE variants SET stock=MAX(stock-?,0) WHERE id=?').run(i.qty, i.variant_id);
    db.prepare('UPDATE orders SET status=? WHERE id=?').run(next, id);
  })();
  flash(req, 'ok', `Order ${o.ref} marked ${next}`);
  res.redirect(req.get('referer') && req.get('referer').includes('/admin') ? req.get('referer') : '/admin/orders');
});

// Users
router.get('/users', (req, res) => {
  const users = db.prepare('SELECT u.id,u.name,u.email,u.phone,u.role,u.created_at,(SELECT COUNT(*) FROM orders WHERE user_id=u.id) orders FROM users u ORDER BY u.id').all();
  res.render('admin/users', { users });
});
router.post('/users/:id/role', (req, res) => {
  const id = int(req.params.id, 1, 1e9), role = req.body.role === 'admin' ? 'admin' : 'user';
  if (id === req.session.userId) flash(req, 'err', "You can't change your own role.");
  else { db.prepare('UPDATE users SET role=? WHERE id=?').run(role, id); flash(req, 'ok', 'Role updated'); }
  res.redirect('/admin/users');
});

module.exports = router;
