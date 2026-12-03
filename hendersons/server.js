// Henderson's Thrift: Express app entry point.
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const db = require('./db');
const cart = require('./lib/cart');

const app = express();
const PROD = process.env.NODE_ENV === 'production';
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.disable('x-powered-by');
if (PROD) app.set('trust proxy', 1);

// SECURITY: security headers and a Content Security Policy
app.use(helmet({
  hsts: PROD,
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      'font-src': ["'self'"],
      'img-src': ["'self'", 'data:'],
      'form-action': ["'self'"],
      'upgrade-insecure-requests': PROD ? [] : null
    }
  }
}));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: PROD ? '7d' : 0 }));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(express.json({ limit: '20kb' }));

// SECURITY: HttpOnly, SameSite session cookie with an idle timeout
app.use(session({
  name: 'ht.sid',
  secret: process.env.SESSION_SECRET || 'dev-only-change-me-' + 'hendersons',
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: PROD, maxAge: 1000 * 60 * 60 * 2 }
}));

// Shared template values
const money = k => '₦' + (k / 100).toLocaleString('en-NG', { minimumFractionDigits: k % 100 ? 2 : 0, maximumFractionDigits: 2 });
app.use((req, res, next) => {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString('hex');
  res.locals.csrf = req.session.csrf;
  res.locals.user = req.session.userId ? db.prepare('SELECT id,name,email,phone,address,city,role FROM users WHERE id=?').get(req.session.userId) : null;
  if (req.session.userId && !res.locals.user) req.session.userId = null;
  res.locals.cartCount = cart.cartCount(req);
  res.locals.money = money;
  res.locals.path = req.path;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  res.locals.categories = db.prepare('SELECT * FROM categories ORDER BY id').all();
  next();
});

// SECURITY: CSRF token check on every state-changing request
function csrfCheck(req, res, next) {
  const t = (req.body && req.body._csrf) || req.get('x-csrf-token');
  if (!t || t.length !== req.session.csrf.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(req.session.csrf))) {
    return res.status(403).render('error', { code: 403, title: 'That form expired', msg: 'Please go back, refresh the page and try again.' });
  }
  next();
}
app.use((req, res, next) => {
  if (req.method !== 'POST' || req.is('multipart/form-data')) return next(); // multipart forms are checked after upload parsing
  csrfCheck(req, res, next);
});
app.locals.csrfCheck = csrfCheck;

app.use(require('./routes/shop'));
app.use(require('./routes/account'));
app.use('/admin', require('./routes/admin'));

app.use((req, res) => res.status(404).render('error', { code: 404, title: 'This rail is empty', msg: "We couldn't find that page. It may have sold out or moved." }));
app.use((err, req, res, next) => { // SECURITY: no stack traces shown to visitors
  console.error(err);
  res.status(500).render('error', { code: 500, title: 'Something went wrong', msg: 'Our side tripped up. Please try again in a moment.' });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(PORT, () => {
    const url = `http://localhost:${PORT}`;
    console.log(`Henderson's Thrift running on ${url}  (close this window to stop it)`);
    // The START-HERE launchers set OPEN_BROWSER so the shop opens by itself once it is ready
    if (process.env.OPEN_BROWSER) {
      const { exec } = require('child_process');
      const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
      exec(cmd, () => {});
    }
  }).on('error', err => {
    if (err.code === 'EADDRINUSE') console.error(`Port ${PORT} is busy. The shop may already be running: open ${'http://localhost:' + PORT} in your browser.`);
    else console.error(err);
    process.exit(1);
  });
}
module.exports = app;
