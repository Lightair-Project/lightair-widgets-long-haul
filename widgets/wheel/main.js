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

// Long Haul incentive wheel: the prizes on a wheel, viewers entering with a chat command, and a
// Spin button (any automation can press it). The result says which prize and who it is for.
var NS = 'http://www.w3.org/2000/svg', spinEl = document.getElementById('spin'), spinning = false, rot = 14, built = '';
function prizes() {
  var l = String(Kit.fields().prizes || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 12);
  return l.length >= 2 ? l : ['Prize', 'Try again'];
}
function entries() { var e = Kit.get('entries', null); return e && typeof e === 'object' ? e : {}; }
function pt(a, r) { var t = a * Math.PI / 180; return [(200 + r * Math.sin(t)).toFixed(1), (200 - r * Math.cos(t)).toFixed(1)]; }
function build() {
  var list = prizes(), key = list.join('|');
  if (key === built) return;
  built = key;
  var n = list.length, step = 360 / n, h = '';
  list.forEach(function (name, i) {
    var c = i * step, a = pt(c - step / 2, 185), b = pt(c + step / 2, 185);
    var fill = i % 2 === 0 ? 'var(--accent)' : '#16224A';
    if (n % 2 && i === n - 1) fill = '#2B3B7A';
    var ink = fill === 'var(--accent)' ? 'var(--ai)' : '#fff';
    h += '<path d="M200 200L' + a[0] + ' ' + a[1] + 'A185 185 0 0 1 ' + b[0] + ' ' + b[1] + 'Z" fill="' + fill + '"/>';
    var up = c > 180, size = Math.max(14, Math.min(25, 138 / (name.length * 0.5)));
    var tf = 'translate(200 200) rotate(' + (up ? c + 90 : c - 90) + ')';
    h += '<text transform="' + tf + '" x="' + (up ? -(185 - 18) : 185 - 18) + '" y="' + (size * 0.35).toFixed(1) + '" text-anchor="' + (up ? 'start' : 'end') +
      '" font-family="Barlow Condensed" font-weight="800" font-size="' + size.toFixed(1) + '" letter-spacing="1" fill="' + ink + '">' + Kit.esc(name.toUpperCase()) + '</text>';
  });
  h += '<circle cx="200" cy="200" r="185" fill="none" stroke="#fff" stroke-width="4"/>';
  document.getElementById('segs').innerHTML = h;
}
function setRot(r, secs) {
  rot = r;
  spinEl.style.transitionDuration = secs ? secs + 's' : '0s';
  spinEl.style.transform = 'rotate(' + r + 'deg)';
}
function draw() {
  var f = Kit.fields(), n = Object.keys(entries()).length, last = Kit.get('last', null);
  build();
  document.getElementById('title').textContent = f.title || '';
  document.getElementById('count').textContent = list_n(prizes().length) ;
  var foot = document.getElementById('foot');
  if (last && !spinning) {
    foot.innerHTML = '<b class="cd acc win">' + Kit.esc(last.prize) + '</b>' + (last.who ? '<span class="mist">' + Kit.esc((f.resultFor || 'for') + ' ' + last.who) + '</span>' : '');
  } else if (!spinning) {
    foot.innerHTML = '<b class="cd acc">' + Kit.esc((f.spinsWord || 'Spins at') + ' ' + (f.spinsAt || '')).trim() + '</b><span class="mist">' + Kit.esc('· ' + n + ' ' + (f.entriesWord || 'entries') + ' · ' + (f.command || '!enter')) + '</span>';
  }
  if (last && !spinning && !spinEl.dataset.rest) { spinEl.dataset.rest = '1'; setRot(restFor(last.idx, last.of), 0); }
}
function list_n(n) { return n + ' prizes'; }
function restFor(idx, of) {
  var n = prizes().length;
  return idx < n && of === n ? -(idx * 360 / n) : 14;
}
function spin() {
  if (spinning) return;
  var list = prizes(), n = list.length, f = Kit.fields(), secs = Math.max(1, +f.seconds || 6);
  var idx = Math.floor(Math.random() * n), names = Object.keys(entries()), step = 360 / n;
  var who = names.length ? entries()[names[Math.floor(Math.random() * names.length)]] : '';
  var target = -(idx * step) + (Math.random() - 0.5) * step * 0.7;
  var next = Math.ceil((rot + 360 * 5) / 360) * 360 + target;
  spinning = true;
  document.getElementById('foot').textContent = '';
  spinEl.classList.add('go');
  setRot(next, document.documentElement.classList.contains('reduce-motion') ? 0.2 : secs);
  var done = function () {
    if (!spinning) return;
    spinning = false;
    spinEl.classList.remove('go');
    rot = target + Math.round((next - target) / 360) * 360;
    Kit.put('last', { prize: list[idx], who: who, idx: idx, of: n, at: Date.now() });
    draw();
  };
  setTimeout(done, secs * 1000 + 150);
}
lightair.on('event', function (e) {
  var f = Kit.fields(), cmd = String(f.command || '!enter').trim().toLowerCase();
  if (Kit.kind(e) !== 'message' || !cmd || String(e.text || '').trim().toLowerCase().split(/\s+/)[0] !== cmd) return;
  var all = entries(), id = (e.user && (e.user.id || e.user.login)) || Kit.name(e);
  if (all[id]) return;
  all[id] = Kit.name(e);
  Kit.put('entries', all);
  draw();
});
lightair.on('button', function (b) {
  if (b === 'spin') spin();
  if (b === 'clear') { Kit.put('entries', {}); Kit.put('last', null); setRot(14, 0); delete spinEl.dataset.rest; draw(); }
});
lightair.on('storage', draw);
Kit.onFields(draw);
