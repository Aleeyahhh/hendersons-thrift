// SECURITY: access-control helpers, enforced on the server.
function requireLogin(req, res, next) {
  if (req.session.userId) return next();
  req.session.returnTo = req.originalUrl;
  req.session.flash = { type: 'info', msg: 'Please sign in first.' };
  res.redirect('/login');
}
function requireAdmin(req, res, next) {
  if (!req.session.userId) return requireLogin(req, res, next);
  if (res.locals.user && res.locals.user.role === 'admin') return next();
  res.status(403).render('error', { code: 403, title: 'Staff only', msg: "This part of the shop is for Henderson's staff." });
}
const wantsJson = req => req.get('x-requested-with') === 'fetch';
const int = (v, min, max) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null; };
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
const PHONE = /^[0-9+()\- ]{7,20}$/;
module.exports = { requireLogin, requireAdmin, wantsJson, int, str, EMAIL, PHONE };
