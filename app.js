/* Aadat: a habit tracker that runs in the browser and from the iPhone Home Screen.
   All data is stored on this device (localStorage). Export a backup from Settings. */
(function () {
  'use strict';

  // ---------- storage ----------
  const KEY = 'aadat.v1';
  const memory = {};
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return memory[k] ?? null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { memory[k] = v; } }
  };
  function blank() { return { version: 1, habits: [], checks: {}, prefs: { view: 'days', installHidden: false, lastBackup: null } }; }
  function load() {
    const raw = store.get(KEY);
    try { const d = JSON.parse(raw); if (d && Array.isArray(d.habits)) return normalize(d); } catch (e) { /* fall through */ }
    if (raw) store.set(KEY + '.unreadable.' + Date.now(), raw); // never overwrite data we could not read
    return blank();
  }
  function validHex(c) { return /^#[0-9a-f]{6}$/i.test(c || ''); }
  function normalize(d) {
    const b = blank();
    (d.habits || []).forEach((h) => { if (!validHex(h.color)) h.color = '#0E7C66'; });
    return { version: 1, habits: d.habits || [], checks: d.checks || {}, prefs: Object.assign(b.prefs, d.prefs || {}) };
  }
  let db = load();
  function save() { store.set(KEY, JSON.stringify(db)); }

  // ---------- background picture (kept apart from habit data so backups stay small) ----------
  const BG = 'aadat.bg';
  function applyBackground() {
    let el = document.getElementById('bg');
    if (!el) { el = document.createElement('div'); el.id = 'bg'; el.setAttribute('aria-hidden', 'true'); document.body.prepend(el); }
    const src = store.get(BG), fade = db.prefs.bgFade ?? 55;
    if (src && /^data:image\/jpeg;base64,/.test(src)) {
      const a = (fade / 100).toFixed(2);
      el.style.backgroundImage = `linear-gradient(rgba(246,245,241,${a}),rgba(246,245,241,${a})),url("${src}")`;
      el.hidden = false;
    } else { el.style.backgroundImage = ''; el.hidden = true; }
  }
  function setBackground(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const max = 1400, k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        let q = 0.8, data = c.toDataURL('image/jpeg', q);
        while (data.length > 1200000 && q > 0.4) { q -= 0.1; data = c.toDataURL('image/jpeg', q); }
        try { localStorage.setItem(BG, data); } catch (e) { reject(new Error('full')); return; }
        resolve();
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad')); };
      img.src = url;
    });
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // ---------- dates ----------
  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const dow = (d) => (d.getDay() + 6) % 7; // Monday = 0
  const weekStart = (d) => addDays(d, -dow(d));
  const today = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const DOW1 = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  // ---------- habit logic ----------
  const COLORS = ['#0E7C66', '#1F5FA8', '#5B2EA6', '#B42318', '#9A5B00', '#2E7D32', '#BE185D', '#3D4247',
    '#C2410C', '#A16207', '#4D7C0F', '#0F766E', '#0369A1', '#4338CA', '#86198F', '#9F1239'];
  // Colour helpers: any colour works; text drawn in it is darkened until it reads on white.
  const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const lum = (hex) => { const [r, g, b] = rgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const toHex = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  function readable(hex) {
    if (!validHex(hex)) return '#1B1D1F';
    let c = rgb(hex);
    for (let i = 0; i < 20 && 1.05 / (lum(toHex(c)) + 0.05) < 4.5; i++) c = c.map((v) => v * 0.9);
    return toHex(c);
  }
  const ICONS = {
    book: 'M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2zM22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z',
    water: 'M12 2.5s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z',
    walk: 'M13 4a2 2 0 1 0 0-.01M9 21l2-6 3 3v3M7 12l3-3 3 2 3 3M14 11l1-4',
    run: 'M15 4a2 2 0 1 0 0-.01M5 20l4-5 3 2 2-5 3 3h3M8 9l3-2 3 1 1 3',
    gym: 'M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12',
    bike: 'M5.5 17.5m-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M18.5 17.5m-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M5.5 17.5L9 10h6l3.5 7.5M12 17.5L9 10M14 6h3l1 4',
    yoga: 'M12 4a2 2 0 1 0 0-.01M4 20c2-1 4-1.5 8-1.5s6 .5 8 1.5M12 8v6M6 12l6 2 6-2',
    sleep: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
    sun: 'M12 12m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
    pen: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
    music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0a3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0a3 3 0 0 1 6 0z',
    food: 'M12 7c-3-3-8-1-8 4 0 5 4 10 8 10s8-5 8-10c0-5-5-7-8-4zM12 7c0-2 1-4 3-4',
    pill: 'M10.5 20.5a5 5 0 0 1-7-7l10-10a5 5 0 0 1 7 7zM8.5 8.5l7 7',
    tooth: 'M7 3c-3 0-4 3-3 6s1 5 2 9 3 4 3 0 1-4 3-4 2 0 3 4 2 4 3 0 1-6 2-9-1-6-3-6-3 1-5 1-3-1-5-1z',
    heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z',
    leaf: 'M5 21c0-9 5-15 15-16-1 10-7 15-15 16zM5 21l8-8',
    brain: 'M12 5a3 3 0 0 0-5.6-1.5A3 3 0 0 0 4 8a3 3 0 0 0 0 5 3 3 0 0 0 3 5 3 3 0 0 0 5 1zM12 5a3 3 0 0 1 5.6-1.5A3 3 0 0 1 20 8a3 3 0 0 1 0 5 3 3 0 0 1-3 5 3 3 0 0 1-5 1zM12 5v14',
    code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
    money: 'M3 6h18v12H3zM12 12m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M6 9v.01M18 15v.01',
    phone: 'M7 2h10v20H7zM11 18h2M4 4l16 16',
    coffee: 'M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h2a2 2 0 0 1 0 4h-2M8 2v3M12 2v3',
    clean: 'M14 4l6 6M3 21l7-2 9-9-5-5-9 9zM10 19l-5-5',
    people: 'M9 8m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M3 20c0-3 3-5 6-5s6 2 6 5M17 6a3 3 0 0 1 0 6M21 20c0-2.5-1.5-4.3-4-4.9',
    star: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.4l-5.6 2.9 1.1-6.2L3 9.7l6.2-.9z'
  };
  // A habit's icon: built-in line icon, an emoji, or a small picture the person added.
  function iconHtml(ic, color, size) {
    if (!ic) return '';
    if (ic.type === 'svg' && ICONS[ic.name]) return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[ic.name]}"/></svg>`;
    if (ic.type === 'emoji') return `<span aria-hidden="true" style="font-size:${Math.round(size * 0.9)}px;line-height:1">${esc(ic.value)}</span>`;
    if (ic.type === 'img' && /^data:image\/(png|jpeg|webp);base64,/.test(ic.src)) return `<img src="${ic.src}" alt="" style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover">`;
    return '';
  }
  function ringIcon(pct, h, size, stroke) {
    const inner = iconHtml(h.icon, readable(h.color), Math.round(size * 0.46));
    return `<span style="position:relative;display:inline-flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;flex-shrink:0">${ring(pct, h.color, size, stroke)}<span style="position:absolute;display:flex">${inner}</span></span>`;
  }
  const onColor = (hex) => (validHex(hex) && lum(hex) > 0.36 ? '#1B1D1F' : '#FFFFFF');
  const amountOn = (h, k) => ((db.checks[h.id] || {})[k] || 0);
  const goalOf = (h) => Math.max(1, h.goal || 1);
  const isDone = (h, k) => amountOn(h, k) >= goalOf(h);

  function weeklyTarget(h) {
    const s = h.schedule;
    if (s.type === 'weekdays') return Math.max(1, s.days.length);
    if (s.type === 'times') return s.times / Math.max(1, s.weeks || 1);
    if (s.type === 'every') return Math.ceil(7 / s.every);
    return 7;
  }
  // Is the habit expected on this day? ("times a week" habits are judged by week instead.)
  function isDue(h, d) {
    const s = h.schedule;
    if (keyOf(d) < h.created) return false;
    if (s.type === 'daily') return true;
    if (s.type === 'weekdays') return s.days.includes(dow(d));
    if (s.type === 'every') {
      for (let i = 1; i < s.every; i++) {
        const p = addDays(d, -i);
        if (keyOf(p) < h.created) break;
        if (isDone(h, keyOf(p))) return false;
      }
      return true;
    }
    return false;
  }
  function weekCount(h, start) {
    let n = 0;
    for (let i = 0; i < 7; i++) if (isDone(h, keyOf(addDays(start, i)))) n++;
    return n;
  }
  // "X times every N weeks" habits are judged per period of N weeks, counted from the habit's first week.
  const periodWeeks = (h) => Math.max(1, h.schedule.weeks || 1);
  function periodStart(h, d) {
    const base = weekStart(parse(h.created)), len = 7 * periodWeeks(h);
    const days = Math.round((weekStart(d) - base) / 864e5);
    return addDays(base, Math.floor(days / len) * len);
  }
  function periodCount(h, start) {
    let n = 0;
    for (let i = 0; i < 7 * periodWeeks(h); i++) if (isDone(h, keyOf(addDays(start, i)))) n++;
    return n;
  }
  const periodMet = (h, start) => periodCount(h, start) >= h.schedule.times;
  function streak(h) {
    const t = today();
    if (h.schedule.type === 'times') {
      const len = 7 * periodWeeks(h);
      let p = periodStart(h, t), n = 0;
      if (!periodMet(h, p)) p = addDays(p, -len);
      while (keyOf(addDays(p, len - 1)) >= h.created && periodMet(h, p)) { n++; p = addDays(p, -len); }
      return { n: n * periodWeeks(h), unit: 'wk' };
    }
    let d = t, n = 0;
    if (!isDone(h, keyOf(d))) d = addDays(d, -1);
    for (let i = 0; i < 3660 && keyOf(d) >= h.created; i++, d = addDays(d, -1)) {
      if (isDone(h, keyOf(d))) { n++; continue; }
      if (isDue(h, d)) break;
    }
    return { n, unit: 'd' };
  }
  function bestStreak(h) {
    const t = today();
    let best = 0, cur = 0;
    if (h.schedule.type === 'times') {
      const len = 7 * periodWeeks(h), now = periodStart(h, t);
      for (let p = periodStart(h, parse(h.created)); p <= t; p = addDays(p, len)) {
        if (periodMet(h, p)) best = Math.max(best, ++cur); else if (p < now) cur = 0;
      }
      return best * periodWeeks(h);
    }
    for (let d = parse(h.created); d <= t; d = addDays(d, 1)) {
      if (isDone(h, keyOf(d))) best = Math.max(best, ++cur);
      else if (isDue(h, d) && keyOf(d) !== keyOf(t)) cur = 0;
    }
    return best;
  }
  // Habit strength, 0-100: rises with each kept day or period, drops gently with each miss.
  function strength(h) {
    const t = today();
    let s = 0;
    if (h.schedule.type === 'times') {
      const len = 7 * periodWeeks(h), now = periodStart(h, t);
      for (let p = periodStart(h, parse(h.created)); p <= t; p = addDays(p, len)) {
        const c = periodCount(h, p);
        if (keyOf(p) === keyOf(now) && c < h.schedule.times) break;
        s += 0.3 * (Math.min(1, c / h.schedule.times) - s);
      }
      return Math.round(s * 100);
    }
    for (let d = parse(h.created); d <= t; d = addDays(d, 1)) {
      const k = keyOf(d), done = isDone(h, k);
      if (k === keyOf(t) && !done) break;
      if (done) s += 0.1 * (1 - s);
      else if (isDue(h, d)) s += 0.1 * (0 - s);
    }
    return Math.round(s * 100);
  }
  function totalDone(h) { return Object.keys(db.checks[h.id] || {}).filter((k) => isDone(h, k)).length; }
  function scheduleText(h) {
    const s = h.schedule;
    let t = s.type === 'daily' ? 'Daily' : s.type === 'times' ? (Math.max(1, s.weeks || 1) === 1 ? (s.times === 1 ? 'Weekly' : s.times + '× a week') : (s.times === 1 ? 'Every ' + s.weeks + ' weeks' : s.times + '× per ' + s.weeks + ' wks'))
      : s.type === 'every' ? 'Every ' + s.every + ' days'
      : s.days.length === 5 && s.days.every((x) => x < 5) ? 'Weekdays'
      : s.days.length === 2 && s.days.includes(5) && s.days.includes(6) ? 'Weekends'
      : s.days.map((x) => DOW[x]).join(', ');
    if (goalOf(h) > 1) t += ' · ' + goalOf(h) + (h.unit ? ' ' + h.unit : '');
    return t;
  }
  function tap(h, k) {
    const g = goalOf(h), a = amountOn(h, k);
    const next = a >= g ? 0 : a + 1;
    db.checks[h.id] = db.checks[h.id] || {};
    if (next === 0) delete db.checks[h.id][k]; else db.checks[h.id][k] = next;
    save();
  }
  const activeHabits = () => db.habits.filter((h) => !h.archived).sort((a, b) => a.order - b.order);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ---------- html helpers ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icons = {
    check: (c, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`,
    cross: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8F8C83" stroke-width="3.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
    plus: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
    back: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>`,
    grid: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`,
    gear: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>`,
    share: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1F5FA8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-3px"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>`
  };
  function ring(pct, color, size = 30, stroke = 5) {
    const r = (size - stroke) / 2, c = 2 * Math.PI * r, cx = size / 2;
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Strength ${pct} percent" style="flex-shrink:0">
      <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="#ECEAE4" stroke-width="${stroke}"/>
      <circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="${pct > 0 ? 'round' : 'butt'}" stroke-dasharray="${(c * pct / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${cx} ${cx})"/>
    </svg>`;
  }
  function nav(active) {
    const chart = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>`;
    const tab = (id, href, ic, label) => `<a href="${href}" ${active === id ? 'aria-current="page"' : ''}>${ic}${label}</a>`;
    return `<nav class="nav" aria-label="Main">${tab('home', '#/', icons.grid, 'Habits')}${tab('stats', '#/stats', chart, 'Stats')}${tab('settings', '#/settings', icons.gear, 'Settings')}</nav>`;
  }
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // ---------- screens ----------
  const app = document.getElementById('app');
  let draft = null;     // habit being created or edited
  let calMonth = null;  // month shown on the stats screen

  // One month of a habit as a small calendar; past days can be tapped.
  function monthCal(h, y, m) {
    const t = today(), first = new Date(y, m, 1), nDays = new Date(y, m + 1, 0).getDate();
    let doneIn = 0, pastIn = 0;
    let cal = DOW1.map((x) => `<div class="dow" aria-hidden="true">${x}</div>`).join('');
    for (let i = 0; i < dow(first); i++) cal += '<div></div>';
    for (let n = 1; n <= nDays; n++) {
      const d = new Date(y, m, n), k = keyOf(d), fut = d > t, done = isDone(h, k), a = amountOn(h, k), isToday = k === keyOf(t);
      const before = k < h.created;
      const missed = !fut && !done && !isToday && !before && h.schedule.type !== 'times' && isDue(h, d);
      const off = !fut && !done && !before && !missed && !isToday && h.schedule.type !== 'times' && !isDue(h, d) && a === 0;
      if (!fut && !before) { pastIn++; if (done) doneIn++; }
      const style = done ? `background:${h.color};color:${onColor(h.color)}`
        : a > 0 ? `box-shadow:inset 0 0 0 2px ${h.color};color:${readable(h.color)}`
        : missed ? 'box-shadow:inset 0 0 0 1.5px #E0A458'
        : isToday ? `box-shadow:inset 0 0 0 2px ${h.color}`
        : off || before ? 'color:#A8A59D' : '';
      const lbl = `${h.name}, ${MONTHS[m]} ${n}: ${done ? 'done' : missed ? 'missed' : a > 0 ? a + ' of ' + goalOf(h) : fut ? 'upcoming' : off ? 'not scheduled' : 'not done'}`;
      cal += fut ? `<div class="d" style="color:#8A8D91" aria-label="${esc(lbl)}">${n}</div>`
        : `<button class="d" data-act="tap" data-id="${h.id}" data-k="${k}" style="${style}" aria-label="${esc(lbl)}">${n}</button>`;
    }
    return { cal, doneIn, pastIn };
  }
  function monthNav(y, m, act) {
    const t = today(), isCur = y === t.getFullYear() && m === t.getMonth();
    return `<div class="monthnav">
      <button class="mbtn" data-act="${act}" data-d="-1" aria-label="Previous month">${icons.back}</button>
      <h2>${MONTHS[m]} ${y}</h2>
      <button class="mbtn" data-act="${act}" data-d="1" aria-label="Next month" ${isCur ? 'disabled' : ''} style="transform:scaleX(-1)">${icons.back}</button></div>`;
  }
  let homeMonth = null;
  const COLS = 5; // how many recent days the main screen shows
  function dayCell(h, d, isToday) {
    const k = keyOf(d), a = amountOn(h, k), g = goalOf(h), ink = readable(h.color);
    let inner = '', state;
    if (a >= g) { inner = icons.check(ink); state = 'done'; }
    else if (a > 0) { inner = `<span style="color:${ink}">${a}/${g}</span>`; state = a + ' of ' + g; }
    else if (k < h.created) { state = 'before this habit started'; }
    else if (h.schedule.type === 'times') { const met = periodMet(h, periodStart(h, d)); inner = met ? '–' : '·'; state = met ? 'goal for this period already met' : 'not done'; }
    else if (isDue(h, d)) { inner = isToday ? '' : icons.cross; state = isToday ? 'not done yet' : 'missed'; }
    else { inner = '–'; state = 'not scheduled'; }
    const label = `${h.name}, ${isToday ? 'today' : DAYS[dow(d)] + ' ' + d.getDate()}: ${state}`;
    return `<button class="cell${isToday ? ' today' : ''}" data-act="tap" data-id="${h.id}" data-k="${k}" aria-label="${esc(label)}">${inner}</button>`;
  }
  function home() {
    const t = today(), hs = activeHabits();
    const doneToday = hs.filter((h) => isDone(h, keyOf(t))).length;
    const days = Array.from({ length: COLS }, (_, i) => addDays(t, -i));
    const install = !isStandalone() && !db.prefs.installHidden ? `<div class="install" role="note">
        <div><b>Add Aadat to your Home Screen</b>
        <p>${isIOS() ? `In Safari, tap Share ${icons.share}, then <b>Add to Home Screen</b>. It opens like an app and works offline.` : 'Use your browser menu and choose <b>Install app</b> or <b>Add to Home screen</b>.'}</p></div>
        <button class="x" data-act="hide-install" aria-label="Hide this tip">✕</button></div>` : '';
    const rows = hs.map((h) => `<div class="row">
        <a class="name" href="#/habit/${h.id}">${ringIcon(strength(h), h, 40, 4)}
          <span class="txt"><span class="n" style="color:${readable(h.color)}">${esc(h.name)}</span><span class="m">${esc(scheduleText(h))}</span></span></a>
        <div class="cols">${days.map((d, i) => dayCell(h, d, i === 0)).join('')}</div></div>`).join('');
    const body = hs.length ? `
      <div class="colhead"><span class="lbl">Last ${COLS} days</span>
        <div class="cols">${days.map((d, i) => `<div class="${i === 0 ? 'now' : ''}"><span class="t">${d.getDate()}</span><span class="b">${i === 0 ? 'Today' : DOW[dow(d)]}</span></div>`).join('')}</div></div>
      <div class="list">${rows}</div>
      <p class="hint">Tap any day to check it off or undo it. The ring is each habit's strength. Tap a habit for its month calendar.</p>`
      : `<div class="empty"><h2>No habits yet</h2><p>Add one with the + button, or start with a few examples.</p>
         <p><button class="btn" data-act="examples">Add examples</button></p></div>`;
    return `<main class="screen">
      <div class="top"><div><div class="date">${DAYS[dow(t)]}, ${MONTHS[t.getMonth()]} ${t.getDate()}</div><h1 class="title">My habits</h1></div>
        ${hs.length ? `<div class="pill">${doneToday} of ${hs.length} today</div>` : ''}</div>
      ${install}
      ${body}
    </main>
    <a class="fab" href="#/new" aria-label="New habit">${icons.plus}</a>
    ${nav('home')}`;
  }
  // Stats tab: every habit's strength, streak and this month at a glance.
  function statsList() {
    const t = today(), hs = activeHabits();
    const cards = hs.map((h) => {
      const sk = streak(h), mc = monthCal(h, t.getFullYear(), t.getMonth());
      return `<a class="card srow" href="#/habit/${h.id}">${ringIcon(strength(h), h, 48, 5)}
        <span class="txt" style="flex:1;min-width:0"><span class="n" style="color:${readable(h.color)};font-weight:600;font-size:16px">${esc(h.name)}</span>
        <span class="m" style="font-size:13px;color:var(--muted)">Strength ${strength(h)} · streak ${sk.n} ${sk.unit === 'wk' ? 'wk' : 'd'} · best ${bestStreak(h)}</span></span>
        <span class="count">${mc.doneIn}<small>/${mc.pastIn}</small></span></a>`;
    }).join('');
    return `<main class="screen stack"><div><div class="date">${MONTHS[t.getMonth()]} ${t.getFullYear()}</div><h1 class="title">Stats</h1></div>
      ${hs.length ? cards + '<p class="hint">Days done this month on the right. Tap a habit for its calendar and history.</p>' : '<div class="empty"><p>No habits yet.</p></div>'}
    </main>${nav('stats')}`;
  }

  function detail(id) {
    const h = db.habits.find((x) => x.id === id);
    if (!h) return notFound();
    const t = today(), st = strength(h), sk = streak(h);
    if (!calMonth || calMonth.id !== id) calMonth = { id, y: t.getFullYear(), m: t.getMonth() };
    const { cal, doneIn, pastIn } = monthCal(h, calMonth.y, calMonth.m);
    const isCurMonth = calMonth.y === t.getFullYear() && calMonth.m === t.getMonth();
    // heatmap: last 26 weeks
    const start = addDays(weekStart(t), -7 * 25);
    let heat = '';
    for (let i = 0; i < 26 * 7; i++) {
      const d = addDays(start, i), k = keyOf(d), a = amountOn(h, k);
      const c = d > t || k < h.created ? 'transparent' : a >= goalOf(h) ? h.color : a > 0 ? h.color + '66' : '#ECEAE4';
      heat += `<span style="background:${c}"></span>`;
    }
    return `<main class="screen stack">
      <div class="bar"><a class="link" href="#/">${icons.back}Habits</a><a class="btn" href="#/edit/${h.id}" style="display:inline-flex;align-items:center;text-decoration:none;color:inherit">Edit</a></div>
      <div><h1 class="title" style="color:${readable(h.color)};font-size:28px;display:flex;align-items:center;gap:10px">${iconHtml(h.icon, readable(h.color), 28)}${esc(h.name)}</h1><div class="date">${esc(scheduleText(h))}</div></div>
      <div class="card" style="display:flex;align-items:center;gap:16px">${ringIcon(st, h, 84, 8)}
        <div><div style="font-size:17px;font-weight:600">Habit strength ${st}</div>
        <div class="date" style="line-height:1.4;margin-top:2px">Each kept ${h.schedule.type === 'times' ? (periodWeeks(h) > 1 ? periodWeeks(h) + '-week period' : 'week') : 'day'} raises it; a miss lowers it a little.</div></div></div>
      <div class="stats3">
        <div class="stat"><div class="v" style="color:#9A4A06">${sk.n}</div><div class="k">Streak (${sk.unit === 'wk' ? 'weeks' : 'days'})</div></div>
        <div class="stat"><div class="v">${bestStreak(h)}</div><div class="k">Best streak</div></div>
        <div class="stat"><div class="v">${totalDone(h)}</div><div class="k">Times done</div></div></div>
      <section class="card">
        <div class="sec"><div style="display:flex;align-items:center;gap:4px">
          <button class="link" data-act="cal" data-d="-1" aria-label="Previous month" style="color:var(--ink)">${icons.back}</button>
          <h2>${MONTHS[calMonth.m]} ${calMonth.y}</h2>
          ${isCurMonth ? '' : `<button class="link" data-act="cal" data-d="1" aria-label="Next month" style="color:var(--ink);transform:scaleX(-1)">${icons.back}</button>`}</div>
          <span>${pastIn ? `${doneIn} of ${pastIn} days` : ''}</span></div>
        <div class="cal">${cal}</div>
        <p class="hint" style="margin-bottom:0">Tap a past day to fix it.</p></section>
      <section class="card"><div class="sec"><h2>Last 6 months</h2><span>${MON[start.getMonth()]} – ${MON[t.getMonth()]}</span></div>
        <div class="heat" aria-label="Six month history">${heat}</div></section>
    </main>${nav('home')}`;
  }

  function form() {
    const d = draft, s = d.schedule, editing = !!db.habits.find((x) => x.id === d.id);
    const summary = s.type === 'daily' ? 'Every day.' : s.type === 'weekdays' ? (s.days.length ? 'On ' + s.days.map((x) => DOW[x]).join(', ') + '.' : 'Pick at least one day.')
      : s.type === 'times' ? ((s.weeks || 1) === 1 ? s.times + (s.times === 1 ? ' time' : ' times') + ' a week, on any days.' : (s.times === 1 ? 'Once' : s.times + ' times') + ' every ' + s.weeks + ' weeks, on any days in that stretch.') : 'Every ' + s.every + ' days, counted from the last time you did it.';
    const opt = (v, l) => `<button class="opt" data-act="stype" data-v="${v}" aria-pressed="${s.type === v}" style="${s.type === v ? `background:${d.color};color:${onColor(d.color)};border-color:${d.color}` : ''}">${l}</button>`;
    let extra = '';
    if (s.type === 'weekdays') extra = `<div class="days7">${DOW1.map((x, i) => `<button class="day" data-act="sday" data-i="${i}" aria-label="${DAYS[i]}" aria-pressed="${s.days.includes(i)}" style="${s.days.includes(i) ? `background:${d.color};color:${onColor(d.color)}` : ''}">${x}</button>`).join('')}</div>`;
    if (s.type === 'times') extra = stepper('times', (s.times === 1 ? 'Once' : s.times + ' times')) + stepper('weeks', (s.weeks || 1) === 1 ? 'every week' : 'every ' + s.weeks + ' weeks') +
      `<div class="presets"><button class="btn" data-act="preset" data-t="1" data-w="1">Once a week</button><button class="btn" data-act="preset" data-t="1" data-w="2">Once every 2 weeks</button><button class="btn" data-act="preset" data-t="1" data-w="4">Once every 4 weeks</button></div>`;
    if (s.type === 'every') extra = stepper('every', 'Every ' + s.every + ' days');
    return `<main class="screen stack">
      <div class="bar"><a class="link" href="${editing ? '#/habit/' + d.id : '#/'}">Cancel</a><h1 style="font-size:18px">${editing ? 'Edit habit' : 'New habit'}</h1><span style="width:52px"></span></div>
      <div><label class="label" for="hname">Name</label><input id="hname" class="input" maxlength="40" value="${esc(d.name)}" placeholder="e.g. Read 20 pages" autocomplete="off"></div>
      <div><span class="label">Color</span><div class="swatches">${COLORS.map((c) => `<button class="swatch" data-act="color" data-c="${c}" aria-label="Color ${c}" aria-pressed="${c === d.color}" style="background:${c};box-shadow:${c === d.color ? `0 0 0 3px var(--bg),0 0 0 5px ${c}` : 'none'}"></button>`).join('')}
        <label class="swatch custom" title="Pick any color" style="${COLORS.includes(d.color) ? '' : `background:${d.color};box-shadow:0 0 0 3px var(--bg),0 0 0 5px ${d.color}`}">
          <span class="sr">Pick any color</span><input type="color" id="hcolor" value="${d.color}"></label></div>
        <div class="date" style="margin-top:8px">Tap the last circle to pick any color.${COLORS.includes(d.color) ? '' : ' Custom color ' + d.color.toUpperCase() + '.'}</div></div>
      <div><span class="label">Icon</span><div class="iconpick">
        <button class="ib" data-act="icon" data-t="none" aria-label="No icon" aria-pressed="${!d.icon}" style="${!d.icon ? `box-shadow:inset 0 0 0 2px ${d.color}` : ''}"><span style="font-size:13px;color:var(--muted)">None</span></button>
        ${Object.keys(ICONS).map((n) => { const on = d.icon && d.icon.type === 'svg' && d.icon.name === n; return `<button class="ib" data-act="icon" data-t="svg" data-n="${n}" aria-label="Icon ${n}" aria-pressed="${!!on}" style="${on ? `background:${d.color}` : ''}">${iconHtml({ type: 'svg', name: n }, on ? onColor(d.color) : '#3D4247', 22)}</button>`; }).join('')}</div>
        <div class="iconown">
          <label class="ownfield"><span class="sr">Use an emoji</span><input id="hemoji" class="unit" maxlength="8" placeholder="Or type an emoji" value="${d.icon && d.icon.type === 'emoji' ? esc(d.icon.value) : ''}" autocomplete="off"></label>
          <label class="btn" style="display:inline-flex;align-items:center;gap:6px;flex-shrink:0">${d.icon && d.icon.type === 'img' ? iconHtml(d.icon, '', 24) : ''}Add picture<input type="file" accept="image/*" id="hicon" class="sr"></label>
        </div></div>
      <div><span class="label">How often</span><div class="opts">${opt('daily', 'Every day')}${opt('weekdays', 'Some days')}${opt('times', 'Weekly / every few weeks')}${opt('every', 'Every few days')}</div>
        <div class="card stack" style="margin-top:8px;padding:14px">${extra}<div>${summary}</div></div></div>
      <div><span class="label">Goal each time</span><div class="card stack" style="padding:12px">
        ${stepper('goal', goalOf(d) === 1 ? 'Done once' : goalOf(d) + ' times')}
        ${goalOf(d) > 1 ? `<input class="unit" id="hunit" maxlength="16" value="${esc(d.unit || '')}" placeholder="Unit, e.g. glasses" aria-label="Unit">` : ''}
        <div class="date">${goalOf(d) > 1 ? 'Each tap adds one. The day counts when you reach the goal.' : 'One tap checks it off.'}</div></div></div>
      <button class="btn primary" data-act="save">${editing ? 'Save changes' : 'Save habit'}</button>
      ${editing ? `<button class="btn danger" data-act="delete">Delete habit</button>` : ''}
    </main>`;
  }
  function stepper(field, text) {
    return `<div class="stepper"><span style="font-size:16px">${text}</span><span style="display:flex;gap:6px">
      <button data-act="step" data-f="${field}" data-d="-1" aria-label="Less">−</button>
      <button data-act="step" data-f="${field}" data-d="1" aria-label="More">+</button></span></div>`;
  }

  function settings() {
    const lb = db.prefs.lastBackup;
    return `<main class="screen stack">
      <h1 class="title">Settings</h1>
      <div class="note">Your habits are saved only on this phone. If you delete Aadat or the phone runs low on space they can be lost, so save a backup now and then.</div>
      <section class="card">
        <div class="setrow"><div><div style="font-weight:600">Save a backup</div><div class="d">${lb ? 'Last saved ' + esc(new Date(lb).toLocaleDateString()) : 'Never saved'}</div></div><button class="btn" data-act="export">Save</button></div>
        <div class="setrow"><div><div style="font-weight:600">Restore a backup</div><div class="d">Replaces what is on this phone</div></div><label class="btn" style="display:inline-flex;align-items:center">Choose<input type="file" accept="application/json,.json" id="importfile" class="sr"></label></div>
        <div class="setrow"><div><div style="font-weight:600">Export as spreadsheet</div><div class="d">CSV of every check-off</div></div><button class="btn" data-act="csv">Export</button></div>
      </section>
      <section class="card">
        <div class="setrow"><div><div style="font-weight:600">Background picture</div><div class="d">${store.get(BG) ? 'Using your picture' : 'Plain background'}</div></div>
          <span style="display:flex;gap:6px">${store.get(BG) ? '<button class="btn" data-act="bg-remove">Remove</button>' : ''}<label class="btn" style="display:inline-flex;align-items:center">Choose<input type="file" accept="image/*" id="bgfile" class="sr"></label></span></div>
        ${store.get(BG) ? `<div class="setrow"><label for="bgfade" style="font-weight:600">Fade</label><input type="range" id="bgfade" min="0" max="90" step="5" value="${db.prefs.bgFade ?? 55}" style="flex:1;max-width:60%;accent-color:var(--accent)" aria-describedby="fadehint"></div>
        <div class="d" id="fadehint" style="padding-bottom:10px">More fade makes text over the picture easier to read.</div>` : ''}
      </section>
      <section class="card">
        <div class="setrow"><div><div style="font-weight:600">Show Home Screen tip</div><div class="d">${isStandalone() ? 'Aadat is running from your Home Screen' : 'How to add Aadat as an app'}</div></div><button class="btn" data-act="show-install">Show</button></div>
        <div class="setrow"><div><div style="font-weight:600">Delete everything</div><div class="d">Removes all habits from this phone</div></div><button class="btn" data-act="wipe" style="color:#B42318">Delete</button></div>
      </section>
      <p class="hint" style="text-align:center">Aadat 1.6</p>
    </main>${nav('settings')}`;
  }
  function notFound() { return `<main class="screen"><p>That habit was not found.</p><a class="link" href="#/">Back to habits</a></main>`; }

  // ---------- router ----------
  let rendering = false;
  function route() {
    if (rendering) return;
    const parts = (location.hash.replace(/^#\/?/, '') || '').split('/');
    let html;
    if (parts[0] === 'habit') html = detail(parts[1]);
    else if (parts[0] === 'new') { if (!draft || draft.existing) draft = newDraft(); html = form(); }
    else if (parts[0] === 'edit') {
      const h = db.habits.find((x) => x.id === parts[1]);
      if (!h) html = notFound();
      else { if (!draft || draft.id !== h.id) draft = Object.assign(JSON.parse(JSON.stringify(h)), { existing: true }); html = form(); }
    }
    else if (parts[0] === 'settings') html = settings();
    else if (parts[0] === 'stats') html = statsList();
    else html = home();
    if (parts[0] !== 'new' && parts[0] !== 'edit') draft = null;
    rendering = true;
    try { app.innerHTML = html; } finally { rendering = false; }
  }
  function newDraft() {
    const used = db.habits.map((h) => h.color);
    return { id: uid(), name: '', color: COLORS.find((c) => !used.includes(c)) || COLORS[0], schedule: { type: 'daily', days: [0, 1, 2, 3, 4], times: 3, every: 2, weeks: 1 }, goal: 1, unit: '' };
  }
  function toast(msg) {
    const el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); el.textContent = msg;
    document.body.appendChild(el); setTimeout(() => el.remove(), 2600);
  }

  // Turn a chosen picture into a small round-friendly square so it fits in storage.
  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const n = 96, c = document.createElement('canvas'); c.width = c.height = n;
        const s = Math.min(img.width, img.height), x = (img.width - s) / 2, y = (img.height - s) / 2;
        c.getContext('2d').drawImage(img, x, y, s, s, 0, 0, n, n);
        URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
      img.src = url;
    });
  }

  // ---------- backup ----------
  async function shareOrDownload(name, text, type) {
    const file = new File([text], name, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return true; }
      catch (e) { if (e.name === 'AbortError') return false; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    return true;
  }
  function csv() {
    const lines = ['habit,date,amount,goal,done'];
    db.habits.forEach((h) => Object.keys(db.checks[h.id] || {}).sort().forEach((k) => {
      const a = amountOn(h, k);
      lines.push([JSON.stringify(h.name), k, a, goalOf(h), a >= goalOf(h) ? 'yes' : 'no'].join(','));
    }));
    return lines.join('\n');
  }

  // ---------- events ----------
  app.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'tap') {
      const h = db.habits.find((x) => x.id === b.dataset.id); if (!h) return;
      tap(h, b.dataset.k); route();
      const again = app.querySelector(`[data-act="tap"][data-id="${h.id}"][data-k="${b.dataset.k}"]`); if (again) again.focus();
    }
    else if (act === 'hmonth') { homeMonth.m += Number(b.dataset.d); if (homeMonth.m < 0) { homeMonth.m = 11; homeMonth.y--; } if (homeMonth.m > 11) { homeMonth.m = 0; homeMonth.y++; } route(); }
    else if (act === 'hide-install') { db.prefs.installHidden = true; save(); route(); }
    else if (act === 'show-install') { db.prefs.installHidden = false; save(); location.hash = '#/'; }
    else if (act === 'cal') { calMonth.m += Number(b.dataset.d); if (calMonth.m < 0) { calMonth.m = 11; calMonth.y--; } if (calMonth.m > 11) { calMonth.m = 0; calMonth.y++; } route(); }
    else if (act === 'examples') {
      const k = keyOf(today());
      [['Read 20 pages', { type: 'daily' }, 1, '', 'book'], ['Drink water', { type: 'daily' }, 8, 'glasses', 'water'], ['Walk 30 min', { type: 'times', times: 4 }, 1, '', 'walk']]
        .forEach(([name, sc, goal, unit, ic], i) => db.habits.push({ id: uid(), name, color: COLORS[i], icon: { type: 'svg', name: ic }, schedule: Object.assign({ days: [0, 1, 2, 3, 4], times: 3, every: 2 }, sc), goal, unit, created: k, order: i }));
      save(); route();
    }
    else if (draft && act === 'preset') { draft.schedule.times = Number(b.dataset.t); draft.schedule.weeks = Number(b.dataset.w); route(); }
    else if (draft && act === 'icon') { draft.icon = b.dataset.t === 'none' ? null : { type: 'svg', name: b.dataset.n }; route(); }
    else if (draft && act === 'color') { draft.color = b.dataset.c; route(); }
    else if (draft && act === 'stype') { draft.schedule.type = b.dataset.v; route(); }
    else if (draft && act === 'sday') {
      const i = Number(b.dataset.i), ds = draft.schedule.days;
      draft.schedule.days = ds.includes(i) ? ds.filter((x) => x !== i) : ds.concat(i).sort();
      route();
    }
    else if (draft && act === 'step') {
      const f = b.dataset.f, dd = Number(b.dataset.d);
      if (f === 'goal') draft.goal = Math.min(99, Math.max(1, goalOf(draft) + dd));
      if (f === 'times') draft.schedule.times = Math.min(7 * (draft.schedule.weeks || 1), Math.max(1, draft.schedule.times + dd));
      if (f === 'weeks') { draft.schedule.weeks = Math.min(12, Math.max(1, (draft.schedule.weeks || 1) + dd)); draft.schedule.times = Math.min(draft.schedule.times, 7 * draft.schedule.weeks); }
      if (f === 'every') draft.schedule.every = Math.min(30, Math.max(2, draft.schedule.every + dd));
      route();
      const again = app.querySelector(`[data-act="step"][data-f="${f}"][data-d="${dd}"]`); if (again) again.focus();
    }
    else if (draft && act === 'save') {
      const name = (draft.name || '').trim();
      if (!name) { toast('Give the habit a name'); const i = document.getElementById('hname'); if (i) i.focus(); return; }
      if (draft.schedule.type === 'weekdays' && !draft.schedule.days.length) { toast('Pick at least one day'); return; }
      const clean = { id: draft.id, name, color: draft.color, icon: draft.icon || null, schedule: draft.schedule, goal: goalOf(draft), unit: (draft.unit || '').trim(),
        created: draft.created || keyOf(today()), order: draft.order ?? db.habits.length, archived: false };
      const i = db.habits.findIndex((x) => x.id === clean.id);
      if (i >= 0) db.habits[i] = clean; else db.habits.push(clean);
      save(); const back = i >= 0 ? '#/habit/' + clean.id : '#/'; draft = null; location.hash = back;
    }
    else if (draft && act === 'delete') {
      if (!confirm('Delete "' + draft.name + '" and all its history?')) return;
      db.habits = db.habits.filter((x) => x.id !== draft.id); delete db.checks[draft.id];
      save(); draft = null; location.hash = '#/';
    }
    else if (act === 'export') {
      const d = keyOf(today());
      const ok = await shareOrDownload('aadat-backup-' + d + '.json', JSON.stringify(db, null, 1), 'application/json');
      if (ok) { db.prefs.lastBackup = new Date().toISOString(); save(); route(); toast('Backup saved'); }
    }
    else if (act === 'bg-remove') { try { localStorage.removeItem(BG); } catch (e) { /* ignore */ } applyBackground(); route(); }
    else if (act === 'csv') { await shareOrDownload('aadat-' + keyOf(today()) + '.csv', csv(), 'text/csv'); }
    else if (act === 'wipe') {
      if (!confirm('Delete all habits and history from this phone? This cannot be undone.')) return;
      db = blank(); save(); try { localStorage.removeItem(BG); } catch (e) { /* ignore */ } applyBackground(); location.hash = '#/'; route();
    }
  });
  app.addEventListener('input', (e) => {
    if (!draft) return;
    if (e.target.id === 'hname') draft.name = e.target.value;
    if (e.target.id === 'hunit') draft.unit = e.target.value;
    if (e.target.id === 'bgfade') { db.prefs.bgFade = Number(e.target.value); applyBackground(); }
    if (e.target.id === 'hemoji') { const v = e.target.value.trim(); draft.icon = v ? { type: 'emoji', value: Array.from(v).slice(0, 4).join('') } : null; }
    if (e.target.id === 'hcolor' && validHex(e.target.value)) draft.color = e.target.value.toUpperCase();
  });
  app.addEventListener('change', (e) => {
    if (e.target.id === 'bgfade') { save(); return; }
    if (e.target.id === 'bgfile' && e.target.files[0]) { setBackground(e.target.files[0]).then(() => { applyBackground(); route(); toast('Background set'); }).catch((err) => toast(err.message === 'full' ? 'That picture is too big to store' : 'That picture could not be used')); return; }
    if (e.target.id === 'hemoji' && draft) { setTimeout(route, 0); return; }
    if (e.target.id === 'hicon' && draft && e.target.files[0]) { shrinkImage(e.target.files[0]).then((src) => { draft.icon = { type: 'img', src }; route(); }).catch(() => toast('That picture could not be used')); return; }
    if (e.target.id === 'hcolor' && draft) { if (validHex(e.target.value)) draft.color = e.target.value.toUpperCase(); route(); return; }
    if (e.target.id !== 'importfile' || !e.target.files[0]) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const d = JSON.parse(r.result);
        if (!d || !Array.isArray(d.habits) || typeof d.checks !== 'object') throw new Error('bad');
        if (!confirm('Replace your habits on this phone with this backup (' + d.habits.length + ' habits)?')) return;
        db = normalize(d); save(); toast('Backup restored'); location.hash = '#/'; route();
      } catch (err) { toast('That file is not an Aadat backup'); }
    };
    r.readAsText(e.target.files[0]);
  });
  window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });
  // Refresh when coming back to the app (the day may have changed).
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !draft) route(); });

  applyBackground();
  route();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then((reg) => reg.update()).catch(() => {}));
    // When a new version takes over, reload once so the new screens show.
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded && !draft) { reloaded = true; location.reload(); } });
  }
  window.__aadat = { db: () => db, strength, streak, bestStreak, isDue, keyOf, parse, addDays, weekCount, weekStart };
})();
