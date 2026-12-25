// WARD marketplace shared helpers
const SB_URL = 'https://ungagrjhdahwgrhsinwi.supabase.co';
const SB_KEY = 'sb_publishable_yP37gVP-FrT3o-xITXMOlg_ZLFHJRfL'; // public key, safe in browser (RLS protects data)
const sb = supabase.createClient(SB_URL, SB_KEY);

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const aed = n => 'AED ' + Number(n || 0).toFixed(2);
const fmtDate = d => d ? new Date(d).toLocaleDateString('en-GB', {day:'numeric', month:'short', year:'numeric'}) : '—';
const EMIRATES = ['Abu Dhabi','Dubai','Sharjah','Ajman','Umm Al Quwain','Ras Al Khaimah','Fujairah'];

function toast(msg) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.style.display = 'block';
  clearTimeout(t._h); t._h = setTimeout(() => t.style.display = 'none', 3800);
}
function errMsg(e) {
  const m = (e && (e.message || e.error_description)) || String(e);
  // Two buyers took the last piece at the same moment: the database refuses the second order (stock can't go below 0).
  if (/products_stock_check|not enough stock/i.test(m)) return 'Sorry, this item just sold out. · عذراً، نفدت الكمية للتو.';
  return m;
}

let RATES = [];
async function loadRates() {
  if (RATES.length) return RATES;
  const { data } = await sb.from('commission_rates').select('*').order('sort');
  RATES = data || []; return RATES;
}
const rateOf = k => (RATES.find(r => r.key === k) || {}).rate || 0;
const catName = k => { const r = RATES.find(r => r.key === k); return r ? `${r.name_en} · ${r.name_ar}` : k; };
const catOptions = sel => RATES.map(r => `<option value="${r.key}" ${r.key === sel ? 'selected' : ''}>${esc(r.name_en)} · ${esc(r.name_ar)} (${r.rate}%)</option>`).join('');

// Estimate what a seller keeps on one sale of `price` (single item, before card fee)
function sellerKeeps(price, cat, plan) {
  const off = 0; // 6 Dec 2026: no commission discounts for any plan
  let comm = price * Math.max(rateOf(cat) - off, 0) / 100;
  const min = price < 50 ? 3 : price <= 100 ? 5 : 0;
  if (comm < min) comm = min;
  return { comm, keep: price - comm };
}

function imgUrl(path) {
  if (!path) return '';
  if (path.startsWith('http')) return path;
  return sb.storage.from('product-images').getPublicUrl(path).data.publicUrl;
}

// Cart (per-browser)
const Cart = {
  get() { try { return JSON.parse(localStorage.getItem('ward_cart') || '[]'); } catch { return []; } },
  set(c) { try { localStorage.setItem('ward_cart', JSON.stringify(c)); } catch {} Cart.badge(); },
  add(id, qty, opt) { opt = (opt || '').trim().slice(0, 60); const c = Cart.get(); const f = c.find(i => i.id === id && (i.opt || '') === opt); f ? f.qty += qty : c.push(opt ? { id, qty, opt } : { id, qty }); Cart.set(c); },
  count() { return Cart.get().reduce((a, i) => a + i.qty, 0); },
  badge() { const b = $('#cartCount'); if (b) b.textContent = Cart.count(); }
};

function header(active) {
  const h = document.createElement('header');
  h.className = 'top';
  h.innerHTML = `<a href="/"><img src="/logo.png" alt="WARD"></a>
  <nav>
    <a href="/market/" class="${active==='shop'?'on':''}">Shop · تسوّقي</a>
    <a href="/market/services.html" class="${active==='services'?'on':''}">Services · خدمات</a>
    <a href="/market/order.html" class="${active==='order'?'on':''}">My order · طلبي</a>
    <a href="/market/seller.html" class="${active==='seller'?'on':''}">Sell on WARD · بيعي معنا</a>
    <a href="/market/cart.html" class="cartlink">Cart · السلة (<span id="cartCount">0</span>)</a>
  </nav>`;
  document.body.prepend(h);
  // account bar: always shows who is logged in, with a clear log-out button
  const bar = document.createElement('div'); bar.className = 'acct'; bar.id = 'acct';
  h.after(bar);
  sb.auth.getSession().then(({ data: { session } }) => {
    if (!session) {
      bar.innerHTML = `<span>New here? · جديدة على ورد؟</span>
        <a class="btn small" href="/market/account.html#signup" onclick="if(location.pathname.endsWith('account.html'))setTimeout(()=>location.reload(),50)">Sign up · حساب جديد</a>
        <a class="btn small ghost" href="/market/account.html#login" onclick="if(location.pathname.endsWith('account.html'))setTimeout(()=>location.reload(),50)">Log in · دخول</a>`;
      return;
    }
    const nav = h.querySelector('nav'); const al = document.createElement('a');
    al.href = '/market/account.html'; al.textContent = 'My account · حسابي'; nav.insertBefore(al, nav.lastElementChild);
    bar.innerHTML = `Logged in as <b>${esc(session.user.email)}</b> · مسجّلة دخول
      <button class="btn small ghost" onclick="logout()">Log out · خروج</button>`;
  });
  const f = document.createElement('footer'); f.className = 'mk';
  f.innerHTML = `<div style="margin-bottom:8px"><span class="paylogos" aria-label="Visa, Mastercard, Apple Pay, Tabby, Tamara, Cash on delivery"><svg viewBox="0 0 60 26" width="46" height="20"><rect width="60" height="26" rx="4" fill="#fff" stroke="#ddd"/><text x="30" y="18" font-family="Arial" font-weight="900" font-style="italic" font-size="14" fill="#1A1F71" text-anchor="middle">VISA</text></svg><svg viewBox="0 0 60 26" width="46" height="20"><rect width="60" height="26" rx="4" fill="#fff" stroke="#ddd"/><circle cx="25" cy="13" r="8" fill="#EB001B"/><circle cx="35" cy="13" r="8" fill="#F79E1B" fill-opacity=".9"/></svg><svg viewBox="0 0 60 26" width="46" height="20"><rect width="60" height="26" rx="4" fill="#000"/><text x="30" y="17.5" font-family="-apple-system,Helvetica,Arial" font-weight="600" font-size="12" fill="#fff" text-anchor="middle">&#63743;Pay</text></svg><svg viewBox="0 0 60 26" width="46" height="20"><rect width="60" height="26" rx="4" fill="#3EEDBF"/><text x="30" y="17.5" font-family="Arial" font-weight="700" font-size="13" fill="#000" text-anchor="middle">tabby</text></svg><svg viewBox="0 0 60 26" width="46" height="20"><rect width="60" height="26" rx="4" fill="#fff" stroke="#ddd"/><text x="30" y="17.5" font-family="Arial" font-weight="700" font-size="12" fill="#E8A07E" text-anchor="middle">tamara</text></svg><svg viewBox="0 0 60 26" width="46" height="20"><rect width="60" height="26" rx="4" fill="#6E1E2B" stroke="#C4A05A"/><text x="30" y="17" font-family="Arial" font-weight="700" font-size="10" fill="#fff" text-anchor="middle">CASH</text></svg></span></div>© 2026 WARD LLC · Sharjah Media City (Shams) · <a href="/terms.html">Terms</a> · <a href="/privacy.html">Privacy</a> · <a href="/#faq">Help &amp; FAQ · المساعدة</a> · <a href="/returns.html">Returns · الإرجاع</a> · <a href="/conduct.html">Seller code</a> · <a href="/market/data-request.html">Your data · بياناتك</a>`;
  document.body.appendChild(f);
  Cart.badge();
}

async function logout() { await sb.auth.signOut(); location.href = '/market/account.html'; }

function stars(avg, n) {
  if (!n) return '';
  const full = Math.round(avg);
  return `<span class="stars" title="${avg} / 5">${'★'.repeat(full)}${'☆'.repeat(5 - full)}</span> <span class="muted">${Number(avg).toFixed(1)} (${n})</span>`;
}
function revImg(path) { return path ? sb.storage.from('review-images').getPublicUrl(path).data.publicUrl : ''; }
function reviewList(rows) {
  if (!rows || !rows.length) return '<p class="muted">No reviews yet · لا توجد تقييمات بعد</p>';
  return rows.map(r => `<div class="rev"><span class="stars">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span>
    <b>${esc(r.buyer_name || 'Buyer')}</b> <span class="muted">· verified purchase · ${fmtDate(r.created_at)}</span>
    ${r.comment ? `<p>${esc(r.comment)}</p>` : ''}
    ${r.photos && r.photos.length ? `<div class="imgs">${r.photos.map(p => `<a href="${esc(revImg(p))}" target="_blank"><div style="background-image:url('${esc(revImg(p))}')"></div></a>`).join('')}</div>` : ''}</div>`).join('');
}

function tag(s) { return `<span class="tag ${esc(s)}">${esc(s)}</span>`; }

// Accessibility: connect each <label> to the field right after it, and name icon-only buttons
let _lblN = 0;
function linkLabels(root = document) {
  root.querySelectorAll('label:not([for])').forEach(l => {
    if (l.querySelector('input,select,textarea')) return;
    let el = l.nextElementSibling;
    while (el && !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && !el.querySelector?.('input,select,textarea')) el = el.nextElementSibling;
    if (el && !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) el = el.querySelector('input,select,textarea');
    if (!el) return;
    if (!el.id) el.id = 'f' + (++_lblN);
    l.htmlFor = el.id;
  });
  root.querySelectorAll('button.x:not([aria-label])').forEach(b => b.setAttribute('aria-label', 'Close · إغلاق'));
  root.querySelectorAll('input[placeholder]:not([aria-label]):not([id])').forEach(i => { if (!i.labels || !i.labels.length) i.setAttribute('aria-label', i.placeholder); });
}
try { new MutationObserver(() => linkLabels()).observe(document.documentElement, { childList: true, subtree: true }); } catch {}
document.addEventListener('DOMContentLoaded', () => linkLabels());

// Shrink a photo in the browser before upload (saves Supabase storage; free plan = 1 GB).
// Max 1600 px on the long side, JPEG, aiming for ~250 KB. If anything fails, the original file is kept.
async function shrinkImage(file, maxSide = 1600, target = 250 * 1024) {
  try {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type) || file.size <= target) return file;
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    let blob = null;
    for (const q of [0.82, 0.72, 0.62, 0.5]) {
      blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= target) break;
    }
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], (file.name.replace(/\.[^.]+$/, '') || 'photo') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; }
}
