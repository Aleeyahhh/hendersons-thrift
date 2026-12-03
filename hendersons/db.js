// Database connection, schema and first-run seed data.
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
const db = new Database(process.env.DB_FILE || path.join(__dirname, 'data', 'shop.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT DEFAULT '',
  address TEXT DEFAULT '', city TEXT DEFAULT '', password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin')), created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS categories(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, slug TEXT NOT NULL UNIQUE, colour TEXT DEFAULT 'halftone-flowers');
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY, category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, description TEXT DEFAULT '',
  price INTEGER NOT NULL CHECK(price >= 0), decade TEXT DEFAULT '', grade TEXT DEFAULT 'A',
  image TEXT DEFAULT '', featured INTEGER DEFAULT 0, active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS variants(
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  size TEXT NOT NULL, stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0), UNIQUE(product_id,size));
CREATE TABLE IF NOT EXISTS cart_items(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  variant_id INTEGER NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL CHECK(qty > 0), PRIMARY KEY(user_id,variant_id));
CREATE TABLE IF NOT EXISTS wishlist(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, PRIMARY KEY(user_id,product_id));
CREATE TABLE IF NOT EXISTS promos(code TEXT PRIMARY KEY, percent INTEGER NOT NULL CHECK(percent BETWEEN 1 AND 90), active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY, ref TEXT NOT NULL UNIQUE, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, city TEXT NOT NULL, notes TEXT DEFAULT '',
  subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, delivery INTEGER NOT NULL, vat INTEGER NOT NULL, total INTEGER NOT NULL,
  promo TEXT DEFAULT '', payment TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Paid', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS order_items(
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  variant_id INTEGER REFERENCES variants(id) ON DELETE SET NULL, name TEXT NOT NULL, size TEXT NOT NULL,
  price INTEGER NOT NULL, qty INTEGER NOT NULL CHECK(qty > 0));
`);

function seed() {
  if (db.prepare('SELECT COUNT(*) n FROM users').get().n) return;
  const addUser = db.prepare('INSERT INTO users(name,email,phone,address,city,password_hash,role) VALUES (?,?,?,?,?,?,?)');
  addUser.run('Henderson Admin', 'admin@hendersons.test', '08000000000', '14 Admiralty Way', 'Lekki, Lagos', bcrypt.hashSync('Admin@123', 10), 'admin');
  addUser.run('Demo Shopper', 'demo@hendersons.test', '08011111111', '3 Bourdillon Road', 'Ikoyi, Lagos', bcrypt.hashSync('Demo@1234', 10), 'user');

  // colour column holds the background picture used for the category tile
  const cats = [['Tops', 'tops', 'orchids'], ['Dresses', 'dresses', 'sparkle-pink'], ['Sets', 'sets', 'plumeria']];
  const addCat = db.prepare('INSERT INTO categories(name,slug,colour) VALUES (?,?,?)');
  const catId = {};
  for (const c of cats) catId[c[1]] = addCat.run(...c).lastInsertRowid;

  // [category, name, photo file, decade, grade, price in naira, featured, sizes "S:1,M:1", description]
  const P = [
    ['tops', 'White halter cami', 'white-halter-cami', '2000s', 'A', 9500, 1, 'S:1,M:1', 'Soft ribbed halter cami. Styled here with a ditsy floral mini, brown leather belt and flip-flops.'],
    ['dresses', 'White tiered sundress', 'white-tiered-sundress', '90s', 'A', 21000, 1, 'M:1', 'Airy cotton sundress with lace insets and a swishy tiered skirt.'],
    ['dresses', 'Cream lace slip dress', 'cream-lace-slip-dress', '90s', 'B', 19500, 0, 'S:1', 'Delicate lace slip with thin straps. One tiny repair at the hem, barely visible.'],
    ['tops', 'Crochet lace baby tee', 'crochet-lace-baby-tee', '2000s', 'A', 11000, 1, 'S:1,M:1', 'Fitted white lace tee. Pair it with a ruffle mini and a straw hat.'],
    ['tops', 'Lime floral cami', 'lime-floral-cami', '2000s', 'A', 10500, 1, 'S:1', 'Bright lime cami with a big orange flower print.'],
    ['tops', 'Baby blue ruffle blouse', 'baby-blue-ruffle-blouse', '90s', 'A', 12500, 1, 'M:1', 'Sheer baby blue blouse with ruffled cap sleeves.'],
    ['tops', 'Green lace cami', 'green-lace-cami', '2000s', 'B', 9000, 0, 'S:1,M:1', 'Stretch lace cami in apple green with a deep V.'],
    ['sets', 'Sunflower tee and plaid shorts', 'sunflower-tee-plaid-shorts-set', '2000s', 'A', 18000, 1, 'S:1', 'Yellow sunflower tee with blue plaid micro shorts. Sold as a set.'],
    ['dresses', 'Tropical print slip dress', 'tropical-print-slip-dress', '90s', 'A', 17500, 1, 'M:1', 'Cobalt and olive tropical print with white hibiscus flowers.'],
    ['dresses', 'Pink pleated tube dress', 'pink-pleated-tube-dress', '2000s', 'A', 23000, 1, 'S:1', 'Strapless micro-pleated dress in pink and orange florals.'],
    ['sets', 'I love Rio tee and red shorts', 'i-love-rio-tee-set', '2000s', 'B', 19000, 0, 'M:1', 'Souvenir baby tee with red shorts and a woven belt. Sold as a set.'],
    ['sets', 'White tank and red shorts', 'white-tank-red-shorts-set', '2000s', 'A', 16500, 0, 'S:1,M:1', 'Ribbed white tank with red shorts trimmed in leopard. Sold as a set.']
  ];
  const addP = db.prepare('INSERT INTO products(category_id,name,slug,description,price,decade,grade,image,featured) VALUES (?,?,?,?,?,?,?,?,?)');
  const addV = db.prepare('INSERT INTO variants(product_id,size,stock) VALUES (?,?,?)');
  db.transaction(() => {
    for (const r of P) {
      const slug = r[1].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const id = addP.run(catId[r[0]], r[1], slug, r[8], r[5] * 100, r[3], r[4], '/img/products/' + r[2] + '.jpg', r[6]).lastInsertRowid;
      for (const s of r[7].split(',')) { const [size, n] = s.split(':'); addV.run(id, size, +n); }
    }
    db.prepare("INSERT INTO promos(code,percent) VALUES ('BUBBLES10',10),('THRIFTY20',20)").run();
  })();
  console.log('Seeded database with 12 products, 2 accounts and 2 promo codes.');
}
seed();
module.exports = db;
