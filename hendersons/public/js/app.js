// Small interactions: menu, AJAX bag and favourites, steppers, validation, hero parallax.
{
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const csrf = $('meta[name=csrf]').content;

  const toast = msg => { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2400); };
  const setCount = n => { const b = $('#bagCount'); b.textContent = n; b.dataset.n = n; b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); $('#bagIcon').setAttribute('aria-label', `Bag, ${n} items`); };
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'x-requested-with': 'fetch', 'x-csrf-token': csrf, 'content-type': 'application/x-www-form-urlencoded' }, body, credentials: 'same-origin' }).then(r => r.json().then(j => ({ status: r.status, j })));

  // Flash messages fade away after a few seconds
  const fl = $('#flash'); if (fl) setTimeout(() => fl.classList.add('gone'), 4200);

  // Mobile menu
  const mb = $('#menuBtn'), links = $('#links');
  mb.addEventListener('click', () => { const o = links.classList.toggle('open'); mb.setAttribute('aria-expanded', o); });

  // Quantity steppers and auto-submit controls
  const autos = new WeakMap();
  const autoSubmit = el => { clearTimeout(autos.get(el)); autos.set(el, setTimeout(() => el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit(), 450)); };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    const inp = b.parentElement.querySelector('input');
    const min = +inp.min || 0, max = inp.max ? +inp.max : 99;
    const v = Math.min(max, Math.max(min, (+inp.value || 0) + +b.dataset.step));
    if (v === +inp.value) { if (+b.dataset.step > 0) toast(`Only ${max} available`); return; }
    inp.value = v;
    if (inp.hasAttribute('data-autosubmit')) autoSubmit(inp);
  });
  $$('[data-autosubmit]').forEach(el => el.addEventListener('change', () => autoSubmit(el)));

  // Size picker updates the stock note and quantity limit
  $$('.sizes input').forEach(r => r.addEventListener('change', () => {
    const s = +r.dataset.stock, q = $('#qty');
    if (q) { q.max = s; if (+q.value > s) q.value = s; }
    const n = $('#stockNote'); if (n) n.textContent = s === 1 ? 'Only one left in this size' : `${s} left in this size`;
  }));

  // Add to bag without leaving the page, with a bubble that flies to the bag
  $$('form[data-ajax=add]').forEach(f => f.addEventListener('submit', e => {
    e.preventDefault();
    const btn = f.querySelector('button.btn'), from = btn.getBoundingClientRect(), to = $('#bagIcon').getBoundingClientRect();
    btn.disabled = true;
    post(f.action, new URLSearchParams(new FormData(f))).then(({ j }) => {
      toast(j.msg);
      if (j.ok) {
        const b = document.createElement('span'); b.className = 'fly';
        b.style.left = from.left + from.width / 2 - 17 + 'px'; b.style.top = from.top + 'px';
        document.body.append(b);
        requestAnimationFrame(() => { b.style.transform = `translate(${to.left - from.left - from.width / 2 + 22}px,${to.top - from.top}px) scale(.4)`; b.style.opacity = '.3'; });
        setTimeout(() => { b.remove(); setCount(j.count); }, 700);
      }
    }).catch(() => f.submit()).finally(() => { btn.disabled = false; });
  }));

  // Favourites
  document.addEventListener('click', e => {
    const h = e.target.closest('[data-fav]');
    if (!h) return;
    e.preventDefault();
    post('/wishlist/' + h.dataset.fav, '').then(({ status, j }) => {
      if (status === 401) { toast(j.msg); setTimeout(() => { location.href = '/login'; }, 900); return; }
      $$(`[data-fav="${h.dataset.fav}"]`).forEach(x => { x.classList.toggle('on', j.on); x.setAttribute('aria-pressed', j.on); x.classList.remove('beat'); void x.offsetWidth; x.classList.add('beat'); });
      toast(j.msg);
    });
  });

  // Confirm before destructive admin actions
  $$('form[data-confirm]').forEach(f => f.addEventListener('submit', e => { if (!confirm(f.dataset.confirm)) e.preventDefault(); }));

  // Inline validation before submit (the server checks everything again)
  const why = el => {
    const v = el.value.trim();
    if (el.required && !v) return 'This field is required.';
    if (v && el.type === 'email' && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v)) return 'Enter a valid email address.';
    if (v && el.type === 'tel' && !/^[0-9+()\- ]{7,20}$/.test(v)) return 'Enter a valid phone number.';
    if (v && el.minLength > 0 && v.length < el.minLength) return `Use at least ${el.minLength} characters.`;
    if (el.name === 'confirm' && el.form.password && v !== el.form.password.value) return "Passwords don't match.";
    return '';
  };
  const show = el => {
    const lab = el.closest('.field'); if (!lab) return true;
    let m = lab.querySelector('.msg'); const w = why(el);
    if (!m && w) { m = document.createElement('span'); m.className = 'msg'; lab.append(m); }
    if (m) m.textContent = w;
    lab.classList.toggle('bad', !!w);
    return !w;
  };
  $$('form[data-validate]').forEach(f => {
    $$('input,textarea', f).forEach(el => el.addEventListener('blur', () => { if (el.value) show(el); }));
    f.addEventListener('submit', e => {
      const bad = $$('input:not([type=hidden]):not([type=radio]),textarea', f).filter(el => !show(el));
      if (bad.length) { e.preventDefault(); bad[0].focus(); return; }
      const b = f.querySelector('[data-busy]'); if (b) { b.disabled = true; b.textContent = b.dataset.busy; }
    });
  });

  // Password strength meter
  const pw = $('[data-strength]');
  if (pw) pw.addEventListener('input', () => {
    const v = pw.value; let s = 0;
    if (v.length >= 8) s++; if (/[A-Za-z]/.test(v) && /\d/.test(v)) s++; if (/[^A-Za-z0-9]/.test(v)) s++; if (v.length >= 12) s++;
    $('#pwBar').style.width = s * 25 + '%';
    $('#pwHint').textContent = ['At least 8 characters, with a letter and a number.', 'Getting there: add a number and a letter.', 'Good password.', 'Strong password.', 'Very strong password ✦'][s];
  });

  // The outfit photos in the hero drift with the pointer
  const hero = $('.hero');
  if (hero && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const pics = $$('.fan a', hero);
    hero.addEventListener('pointermove', e => {
      const r = hero.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      pics.forEach((p, i) => { const k = (i + 1) * 8; p.style.translate = `${x * k}px ${y * k}px`; });
    });
  }
}
