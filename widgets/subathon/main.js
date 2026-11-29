// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Long Haul's theme, icons and the clock arithmetic shared by its widgets.
var LH = (function () {
  var root = document.documentElement;
  function rgb(hex) {
    var h = String(hex || '#FFB627').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) || 0; });
  }
  function lum(c) {
    var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function theme(f) {
    var acc = f.accent || '#FFB627', c = rgb(acc), op = (+f.plateOpacity || 92) / 100;
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--accent', acc);
    set('--ai', lum(c) > 0.25 ? '#0A122C' : '#FFFFFF');
    set('--plate', 'rgba(10,18,44,' + op + ')');
    set('--s', String((+f.textSize || 100) / 100));
    set('--tint', 'rgba(' + c.join(',') + ',.16)');
  }
  Kit.onFields(theme);

  // the 70-unit icons of the design; drawn in the colour the widget gives (c)
  var P = {
    follow: '<g fill="none" stroke="C" stroke-width="6" stroke-linecap="round"><circle cx="28" cy="22" r="11"/><path d="M8 58c2-12 11-18 20-18s18 6 20 18M56 14v16M48 22h16"/></g>',
    sub: '<path fill="C" d="M35 5l8.6 18.4 20.2 2.4-14.9 13.9 3.9 20L35 49.9 17.2 59.7l3.9-20L6.2 25.8l20.2-2.4z"/>',
    paid: '<g fill="none" stroke="C" stroke-width="6" stroke-linecap="round"><circle cx="35" cy="35" r="28"/><path d="M43 24c-2-3-5-4-8-4-5 0-8 3-8 7 0 11 17 5 17 16 0 4-3 7-9 7-4 0-7-2-9-5M35 14v6M35 50v6"/></g>',
    cheer: '<path fill="C" d="M35 6l27 22-27 36L8 28z"/><path d="M8 28h54M24 28l11 36 11-36M24 28l11-22 11 22" stroke="K" stroke-width="3" fill="none"/>',
    raid: '<g fill="none" stroke="C" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14l22 21-22 21M36 14l22 21-22 21"/></g>',
    redeem: '<g fill="none" stroke="C" stroke-width="6" stroke-linejoin="round"><path d="M6 20h58v10a6 6 0 000 12v10H6V42a6 6 0 000-12z"/><path d="M44 20v32" stroke-dasharray="4 5"/></g>',
    link: '<g fill="none" stroke="C" stroke-width="3.5" stroke-linecap="round"><circle cx="17" cy="17" r="6"/><path d="M23 17v3c0 3 6 3 6-3a12 12 0 10-5 10"/></g>'
  };
  // icon(kind, size, ink, line): ink is the main colour, line the cut-line colour of the cheer gem
  function icon(kind, size, ink, line) {
    var vb = kind === 'link' ? '0 0 34 34' : '0 0 70 70';
    return '<svg class="ic" width="' + size + '" height="' + size + '" viewBox="' + vb + '" aria-hidden="true">' +
      (P[kind] || '').replace(/stroke="C"/g, 'stroke="' + ink + '"').replace(/fill="C"/g, 'fill="' + ink + '"').replace(/stroke="K"/g, 'stroke="' + (line || '#FFB627') + '"') + '</svg>';
  }
  // the small chat badges: host crown, moderator shield, subscriber star, VIP diamond
  var B = {
    host: '<path d="M2 15l2-9 4 4 2-6 2 6 4-4 2 9z" fill="#FFB627"/>',
    mod: '<path d="M10 2l7 3v5c0 4-3 7-7 8-4-1-7-4-7-8V5z" fill="#9BE8B0"/>',
    sub: '<path d="M10 1.5l2.5 5.5 6 .7-4.4 4.1 1.2 5.9L10 14.7l-5.3 3 1.2-5.9L1.5 7.7l6-.7z" fill="#C9A8FF"/>',
    vip: '<path d="M10 2l7 8-7 8-7-8z" fill="#FF8FA3"/>'
  };
  function badge(name) {
    return B[name] ? '<svg class="bd" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">' + B[name] + '</svg>' : '';
  }
  var NAMES = ['#FFB627', '#9BE8B0', '#7FD6FF', '#FF8FA3', '#FFD166', '#C9A8FF'];
  function nameColour(n) {
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }

  // seconds an event adds to the clock, by the widget's own rates (minutes), as the timer counts them
  function addSeconds(e, f) {
    var k = Kit.kind(e), a = e.paid ? +e.paid.amount || 0 : 0, m = 0;
    if (k === 'follow') m = +f.perFollow || 0;
    else if (k === 'sub') m = +f.perSub || 0;
    else if (k === 'paid') m = a * (+f.perMoney || 0);
    else if (k === 'cheer') m = a / 100 * (+f.perHundredBits || 0);
    return Math.round(m * 60);
  }
  function plus(sec) { return '+' + Kit.clock(sec); }
  function money(n, f) { return (f.currency || '$') + Math.round(n).toLocaleString(); }
  return { icon: icon, badge: badge, nameColour: nameColour, addSeconds: addSeconds, plus: plus, money: money };
})();

// Long Haul subathon timer: the clock Lightair keeps (so it counts while this page is closed),
// drawn big; when time is added the number pops and a pill says how much and from whom.
var timeEl = document.getElementById('time'), addEl = document.getElementById('add'), shown = null, hideT = null;
function store() { return lightair.storage || {}; }
function remaining() {
  var s = store(), f = Kit.fields();
  if (s.running && s.endAt) return Math.max(0, s.endAt - Date.now());
  if (s.remaining != null) return s.remaining;
  return (+f.startMinutes || 60) * 60000;
}
// how long the clock has run, so far, kept here beside the clock (it only needs this page open
// when the clock starts or stops)
function ran() {
  var s = store(), since = s.since;
  return (+s.ranMs || 0) + (s.running && since ? Date.now() - since : 0);
}
function track() {
  var s = store(), now = Date.now();
  if (s.running && !s.since) Kit.put('since', now);
  if (!s.running && s.since) { Kit.put('ranMs', (+s.ranMs || 0) + now - s.since); Kit.put('since', null); }
}
function draw() {
  var f = Kit.fields(), s = store(), left = remaining(), t = Math.ceil(left / 1000);
  var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), sec = t % 60;
  var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
  timeEl.innerHTML = h + '<i>:</i>' + p2(m) + '<i>:</i>' + p2(sec);
  
  document.getElementById('title').textContent = f.title || '';
  var started = s.running || s.remaining != null || +s.ranMs > 0, el = ran();
  timeEl.classList.toggle('idle', !started);
  document.getElementById('hour').textContent = started ? (f.hourWord || 'Hour') + ' ' + (Math.floor(el / 3600000) + 1) + (s.running ? '' : ' · ' + (f.pausedWord || 'paused')) : (f.readyWord || 'Ready');
  var cap = (+f.maxHours || 0) * 3600000, projected = el + left;
  document.getElementById('cap').textContent = cap ? 'cap ' + (+f.maxHours) + ':00:00' : 'no cap';
  document.getElementById('fill').style.width = Math.max(0, Math.min(100, cap ? projected / cap * 100 : 100)) + '%';
}
function added(a) {
  if (!a || a.at === shown) return;
  var first = shown === null;
  shown = a.at;
  var age = Date.now() - a.at;
  if (first && age > 6000) return;
  document.getElementById('addT').textContent = '+' + Kit.clock((a.ms || 0) / 1000);
  document.getElementById('addW').textContent = (Kit.fields().fromWord || 'from') + ' ' + (a.from || '');
  document.getElementById('addW').style.display = a.from ? '' : 'none';
  addEl.classList.add('on');
  timeEl.classList.remove('pop'); void timeEl.offsetWidth; timeEl.classList.add('pop');
  clearTimeout(hideT);
  hideT = setTimeout(function () { addEl.classList.remove('on'); }, Math.max(1000, 6000 - Math.max(0, age)));
}
lightair.on('button', function (b) { if (b === 'reset') { Kit.put('ranMs', 0); Kit.put('since', null); } });
lightair.on('storage', function (s) { track(); draw(); added(s.lastAdded); });
Kit.onFields(draw);
lightair.on('load', function () { track(); draw(); added(store().lastAdded); setInterval(function () { track(); draw(); }, 250); });
