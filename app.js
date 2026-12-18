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
    try { const d = JSON.parse(store.get(KEY)); if (d && Array.isArray(d.habits)) return normalize(d); } catch (e) { /* fall through */ }
    return blank();
  }
  function normalize(d) {
    const b = blank();
    return { version: 1, habits: d.habits || [], checks: d.checks || {}, prefs: Object.assign(b.prefs, d.prefs || {}) };
  }
  let db = load();
  function save() { store.set(KEY, JSON.stringify(db)); }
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
  const COLORS = ['#0E7C66', '#1F5FA8', '#5B2EA6', '#B42318', '#9A5B00', '#2E7D32', '#BE185D', '#3D4247'];
  const amountOn = (h, k) => ((db.checks[h.id] || {})[k] || 0);
  const goalOf = (h) => Math.max(1, h.goal || 1);
  const isDone = (h, k) => amountOn(h, k) >= goalOf(h);

  function weeklyTarget(h) {
    const s = h.schedule;
    if (s.type === 'weekdays') return Math.max(1, s.days.length);
    if (s.type === 'times') return s.times;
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
  function streak(h) {
    const t = today();
    if (h.schedule.type === 'times') {
      let w = weekStart(t), n = 0;
      if (weekCount(h, w) < h.schedule.times) w = addDays(w, -7);
      while (keyOf(addDays(w, 6)) >= h.created && weekCount(h, w) >= h.schedule.times) { n++; w = addDays(w, -7); }
      return { n, unit: 'wk' };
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
      for (let w = weekStart(parse(h.created)); w <= t; w = addDays(w, 7)) {
        if (weekCount(h, w) >= h.schedule.times) best = Math.max(best, ++cur); else if (w < weekStart(t)) cur = 0;
      }
      return best;
    }
    for (let d = parse(h.created); d <= t; d = addDays(d, 1)) {
      if (isDone(h, keyOf(d))) best = Math.max(best, ++cur);
      else if (isDue(h, d) && keyOf(d) !== keyOf(t)) cur = 0;
    }
    return best;
  }
  // Habit strength, 0-100: rises with each kept day or week, drops gently with each miss.
  function strength(h) {
    const t = today();
    let s = 0;
    if (h.schedule.type === 'times') {
      for (let w = weekStart(parse(h.created)); w <= t; w = addDays(w, 7)) {
        const c = weekCount(h, w), cur = keyOf(w) === keyOf(weekStart(t));
        if (cur && c < h.schedule.times) break;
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
    let t = s.type === 'daily' ? 'Daily' : s.type === 'times' ? s.times + '× a week'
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
    return `<nav class="nav" aria-label="Main">
      <a href="#/" ${active === 'home' ? 'aria-current="page"' : ''}>${icons.grid}Habits</a>
      <a href="#/settings" ${active === 'settings' ? 'aria-current="page"' : ''}>${icons.gear}Settings</a>
    </nav>`;
  }
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  // ---------- screens ----------
  const app = document.getElementById('app');
  let draft = null;     // habit being created or edited
  let calMonth = null;  // month shown on the stats screen

  function home() {
    const t = today(), hs = activeHabits(), days = db.prefs.view === 'days';
    const doneToday = hs.filter((h) => isDone(h, keyOf(t))).length;
    let heads;
    if (days) heads = [0, 1, 2, 3, 4].map((i) => { const d = addDays(t, -i); return { t: d.getDate(), b: i === 0 ? 'Today' : DOW[dow(d)] }; });
    else heads = [0, 1, 2, 3, 4].map((i) => { const w = addDays(weekStart(t), -7 * i); return i === 0 ? { t: 'This', b: 'week' } : { t: MON[w.getMonth()], b: w.getDate() }; });

    const install = !isStandalone() && !db.prefs.installHidden ? `<div class="install" role="note">
        <div><b>Add Aadat to your Home Screen</b>
        <p>${isIOS() ? `In Safari, tap Share ${icons.share}, then <b>Add to Home Screen</b>. It opens like an app and works offline.` : 'Use your browser menu and choose <b>Install app</b> or <b>Add to Home screen</b>.'}</p></div>
        <button class="x" data-act="hide-install" aria-label="Hide this tip">✕</button></div>` : '';

    const rows = hs.map((h) => {
      const cells = [0, 1, 2, 3, 4].map((i) => {
        if (days) {
          const d = addDays(t, -i), k = keyOf(d), a = amountOn(h, k), g = goalOf(h);
          let inner = '', state;
          if (a >= g) { inner = icons.check(h.color); state = 'done'; }
          else if (a > 0) { inner = `<span style="color:${h.color}">${a}/${g}</span>`; state = a + ' of ' + g; }
          else if (k < h.created) { inner = ''; state = 'before this habit started'; }
          else if (h.schedule.type === 'times') { inner = '·'; state = 'not done'; }
          else if (isDue(h, d)) { inner = i === 0 ? '' : icons.cross; state = i === 0 ? 'not done yet' : 'missed'; }
          else { inner = '–'; state = 'not scheduled'; }
          const label = `${h.name}, ${i === 0 ? 'today' : DAYS[dow(d)] + ' ' + d.getDate()}: ${state}`;
          return `<button class="cell${i === 0 ? ' today' : ''}" data-act="tap" data-id="${h.id}" data-k="${k}" aria-label="${esc(label)}">${inner}</button>`;
        }
        const w = addDays(weekStart(t), -7 * i), n = weekCount(h, w), tg = weeklyTarget(h), met = n >= tg;
        const style = met ? `background:${h.color};color:#fff` : '';
        return `<div class="cell${i === 0 && !met ? ' today' : ''}" style="${style}" role="img" aria-label="${esc(h.name)}, week of ${MON[w.getMonth()]} ${w.getDate()}: ${n} of ${tg}">${n}/${tg}</div>`;
      }).join('');
      return `<div class="row">
        <a class="name" href="#/habit/${h.id}">${ring(strength(h), h.color)}
          <span class="txt"><span class="n" style="color:${h.color}">${esc(h.name)}</span><span class="m">${esc(scheduleText(h))}</span></span></a>
        <div class="cols">${cells}</div></div>`;
    }).join('');

    const body = hs.length ? `
      <div class="colhead"><span class="lbl">${days ? 'Last 5 days' : 'Last 5 weeks'}</span>
        <div class="cols">${heads.map((x, i) => `<div class="${i === 0 ? 'now' : ''}"><span class="t">${x.t}</span><span class="b">${x.b}</span></div>`).join('')}</div></div>
      <div class="list">${rows}</div>
      <p class="hint">${days ? 'Tap a day to check it off. Tap again to undo. The ring shows how strong each habit is.' : 'Times done each week against the weekly goal. A filled box means the goal was met.'}</p>`
      : `<div class="empty"><h2>No habits yet</h2><p>Add one with the + button, or start with a few examples.</p>
         <p><button class="btn" data-act="examples">Add examples</button></p></div>`;

    return `<main class="screen">
      <div class="top"><div><div class="date">${DAYS[dow(t)]}, ${MONTHS[t.getMonth()]} ${t.getDate()}</div><h1 class="title">My habits</h1></div>
        ${hs.length ? `<div class="pill">${doneToday} of ${hs.length} today</div>` : ''}</div>
      ${install}
      ${hs.length ? `<div class="seg" role="group" aria-label="View">
        <button data-act="view" data-v="days" aria-pressed="${days}">Days</button>
        <button data-act="view" data-v="weeks" aria-pressed="${!days}">Weeks</button></div>` : ''}
      ${body}
    </main>
    <a class="fab" href="#/new" aria-label="New habit">${icons.plus}</a>
    ${nav('home')}`;
  }

  function detail(id) {
    const h = db.habits.find((x) => x.id === id);
    if (!h) return notFound();
    const t = today(), st = strength(h), sk = streak(h);
    if (!calMonth || calMonth.id !== id) calMonth = { id, y: t.getFullYear(), m: t.getMonth() };
    const first = new Date(calMonth.y, calMonth.m, 1), nDays = new Date(calMonth.y, calMonth.m + 1, 0).getDate();
    let doneIn = 0, pastIn = 0;
    let cal = DOW1.map((x) => `<div class="dow" aria-hidden="true">${x}</div>`).join('');
    for (let i = 0; i < dow(first); i++) cal += '<div></div>';
    for (let n = 1; n <= nDays; n++) {
      const d = new Date(calMonth.y, calMonth.m, n), k = keyOf(d), fut = d > t, done = isDone(h, k), a = amountOn(h, k);
      const missed = !fut && !done && k !== keyOf(t) && isDue(h, d);
      if (!fut && k >= h.created) { pastIn++; if (done) doneIn++; }
      const style = done ? `background:${h.color};color:#fff` : missed ? 'box-shadow:inset 0 0 0 1.5px #E0A458' : a > 0 ? `box-shadow:inset 0 0 0 1.5px ${h.color}` : '';
      const lbl = `${MONTHS[calMonth.m]} ${n}: ${done ? 'done' : missed ? 'missed' : a > 0 ? a + ' of ' + goalOf(h) : fut ? 'upcoming' : 'not done'}`;
      cal += fut ? `<div class="d" style="color:#8A8D91" aria-label="${lbl}">${n}</div>`
        : `<button class="d" data-act="tap" data-id="${h.id}" data-k="${k}" style="${style}" aria-label="${lbl}">${n}</button>`;
    }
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
      <div><h1 class="title" style="color:${h.color};font-size:28px">${esc(h.name)}</h1><div class="date">${esc(scheduleText(h))}</div></div>
      <div class="card" style="display:flex;align-items:center;gap:16px">${ring(st, h.color, 84, 9)}
        <div><div style="font-size:17px;font-weight:600">Habit strength ${st}</div>
        <div class="date" style="line-height:1.4;margin-top:2px">Each kept ${h.schedule.type === 'times' ? 'week' : 'day'} raises it; a miss lowers it a little.</div></div></div>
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
      : s.type === 'times' ? s.times + ' times a week, on any days.' : 'Every ' + s.every + ' days, counted from the last time you did it.';
    const opt = (v, l) => `<button class="opt" data-act="stype" data-v="${v}" aria-pressed="${s.type === v}" style="${s.type === v ? `background:${d.color};color:#fff;border-color:${d.color}` : ''}">${l}</button>`;
    let extra = '';
    if (s.type === 'weekdays') extra = `<div class="days7">${DOW1.map((x, i) => `<button class="day" data-act="sday" data-i="${i}" aria-label="${DAYS[i]}" aria-pressed="${s.days.includes(i)}" style="${s.days.includes(i) ? `background:${d.color};color:#fff` : ''}">${x}</button>`).join('')}</div>`;
    if (s.type === 'times') extra = stepper('times', s.times + ' times a week');
    if (s.type === 'every') extra = stepper('every', 'Every ' + s.every + ' days');
    return `<main class="screen stack">
      <div class="bar"><a class="link" href="${editing ? '#/habit/' + d.id : '#/'}">Cancel</a><h1 style="font-size:18px">${editing ? 'Edit habit' : 'New habit'}</h1><span style="width:52px"></span></div>
      <div><label class="label" for="hname">Name</label><input id="hname" class="input" maxlength="40" value="${esc(d.name)}" placeholder="e.g. Read 20 pages" autocomplete="off"></div>
      <div><span class="label">Color</span><div class="swatches">${COLORS.map((c) => `<button class="swatch" data-act="color" data-c="${c}" aria-label="Color ${c}" aria-pressed="${c === d.color}" style="background:${c};box-shadow:${c === d.color ? `0 0 0 3px var(--bg),0 0 0 5px ${c}` : 'none'}"></button>`).join('')}</div></div>
      <div><span class="label">How often</span><div class="opts">${opt('daily', 'Every day')}${opt('weekdays', 'Some days')}${opt('times', 'Times a week')}${opt('every', 'Every few days')}</div>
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
        <div class="setrow"><div><div style="font-weight:600">Show Home Screen tip</div><div class="d">${isStandalone() ? 'Aadat is running from your Home Screen' : 'How to add Aadat as an app'}</div></div><button class="btn" data-act="show-install">Show</button></div>
        <div class="setrow"><div><div style="font-weight:600">Delete everything</div><div class="d">Removes all habits from this phone</div></div><button class="btn" data-act="wipe" style="color:#B42318">Delete</button></div>
      </section>
      <p class="hint" style="text-align:center">Aadat 1.0</p>
    </main>${nav('settings')}`;
  }
  function notFound() { return `<main class="screen"><p>That habit was not found.</p><a class="link" href="#/">Back to habits</a></main>`; }

  // ---------- router ----------
  function route() {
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
    else html = home();
    if (parts[0] !== 'new' && parts[0] !== 'edit') draft = null;
    app.innerHTML = html;
  }
  function newDraft() {
    const used = db.habits.map((h) => h.color);
    return { id: uid(), name: '', color: COLORS.find((c) => !used.includes(c)) || COLORS[0], schedule: { type: 'daily', days: [0, 1, 2, 3, 4], times: 3, every: 2 }, goal: 1, unit: '' };
  }
  function toast(msg) {
    const el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); el.textContent = msg;
    document.body.appendChild(el); setTimeout(() => el.remove(), 2600);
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
    else if (act === 'view') { db.prefs.view = b.dataset.v; save(); route(); }
    else if (act === 'hide-install') { db.prefs.installHidden = true; save(); route(); }
    else if (act === 'show-install') { db.prefs.installHidden = false; save(); location.hash = '#/'; }
    else if (act === 'cal') { calMonth.m += Number(b.dataset.d); if (calMonth.m < 0) { calMonth.m = 11; calMonth.y--; } if (calMonth.m > 11) { calMonth.m = 0; calMonth.y++; } route(); }
    else if (act === 'examples') {
      const k = keyOf(today());
      [['Read 20 pages', { type: 'daily' }, 1, ''], ['Drink water', { type: 'daily' }, 8, 'glasses'], ['Walk 30 min', { type: 'times', times: 4 }, 1, '']]
        .forEach(([name, sc, goal, unit], i) => db.habits.push({ id: uid(), name, color: COLORS[i], schedule: Object.assign({ days: [0, 1, 2, 3, 4], times: 3, every: 2 }, sc), goal, unit, created: k, order: i }));
      save(); route();
    }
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
      if (f === 'times') draft.schedule.times = Math.min(7, Math.max(1, draft.schedule.times + dd));
      if (f === 'every') draft.schedule.every = Math.min(30, Math.max(2, draft.schedule.every + dd));
      route();
      const again = app.querySelector(`[data-act="step"][data-f="${f}"][data-d="${dd}"]`); if (again) again.focus();
    }
    else if (draft && act === 'save') {
      const name = (draft.name || '').trim();
      if (!name) { toast('Give the habit a name'); const i = document.getElementById('hname'); if (i) i.focus(); return; }
      if (draft.schedule.type === 'weekdays' && !draft.schedule.days.length) { toast('Pick at least one day'); return; }
      const clean = { id: draft.id, name, color: draft.color, schedule: draft.schedule, goal: goalOf(draft), unit: (draft.unit || '').trim(),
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
    else if (act === 'csv') { await shareOrDownload('aadat-' + keyOf(today()) + '.csv', csv(), 'text/csv'); }
    else if (act === 'wipe') {
      if (!confirm('Delete all habits and history from this phone? This cannot be undone.')) return;
      db = blank(); save(); location.hash = '#/'; route();
    }
  });
  app.addEventListener('input', (e) => {
    if (!draft) return;
    if (e.target.id === 'hname') draft.name = e.target.value;
    if (e.target.id === 'hunit') draft.unit = e.target.value;
  });
  app.addEventListener('change', (e) => {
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

  route();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  window.__aadat = { db: () => db, strength, streak, bestStreak, isDue, keyOf, parse, addDays, weekCount, weekStart };
})();
