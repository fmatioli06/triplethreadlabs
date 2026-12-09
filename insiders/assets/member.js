/* Triple Thread Insiders: shared helpers for member tools.
   Plain script (no modules) so it runs from a saved copy too.
   Exposes one global: TT. */
(function () {
  'use strict';

  var ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* Read a number from an input. Blank or junk returns null so a tool can
     tell "not entered" apart from a real zero. */
  function num(elOrId) {
    var el = typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
    if (!el) return null;
    var raw = String(el.value).replace(/[$,%\s]/g, '');
    if (raw === '') return null;
    var n = parseFloat(raw);
    return isFinite(n) ? n : null;
  }

  function money(n, opts) {
    opts = opts || {};
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var neg = n < 0;
    var abs = Math.abs(n);
    var digits = opts.whole && Math.round(abs) === abs ? 0 : 2;
    var s = abs.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    return (neg ? '-$' : '$') + s;
  }

  function pct(n, digits) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return (n * 100).toFixed(digits === undefined ? 0 : digits) + '%';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* Per-tool storage on this device. Fails quietly (private mode, full disk). */
  function store(key) {
    var k = 'tti:' + key;
    return {
      load: function (fallback) {
        try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
      },
      save: function (obj) {
        try { localStorage.setItem(k, JSON.stringify(obj)); return true; } catch (e) { return false; }
      },
      clear: function () { try { localStorage.removeItem(k); } catch (e) {} }
    };
  }

  /* Save/restore every [data-save] field inside root (inputs, selects, textareas, checkboxes). */
  function collect(root) {
    var out = {};
    $$('[data-save]', root).forEach(function (el) {
      var key = el.id || el.name;
      if (!key) return;
      out[key] = el.type === 'checkbox' ? el.checked : el.value;
    });
    return out;
  }
  function apply(root, data) {
    if (!data) return;
    $$('[data-save]', root).forEach(function (el) {
      var key = el.id || el.name;
      if (!(key in data)) return;
      if (el.type === 'checkbox') el.checked = !!data[key]; else el.value = data[key];
    });
  }

  var toastEl, toastTimer;
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastEl);
    }
    toastEl.innerHTML = ICON_CHECK + '<span>' + esc(msg) + '</span>';
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('is-on'); }, 2200);
  }

  function copy(text, btn, msg) {
    function done() {
      toast(msg || 'Copied. Paste it into your message.');
      if (btn) {
        var old = btn.innerHTML;
        btn.classList.add('is-done');
        btn.innerHTML = ICON_CHECK + 'Copied';
        setTimeout(function () { btn.classList.remove('is-done'); btn.innerHTML = old; }, 1800);
      }
    }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta); done();
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else { fallback(); }
  }

  /* Count a number up to its new value. fmt turns a number into display text. */
  var counters = new WeakMap();
  function countTo(el, to, fmt) {
    if (!el) return;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var from = counters.has(el) ? counters.get(el) : 0;
    counters.set(el, to);
    if (reduce || !isFinite(from) || !isFinite(to) || from === to) { el.textContent = fmt(to); return; }
    var start = null, dur = 380;
    if (el._raf) cancelAnimationFrame(el._raf);
    function step(t) {
      if (start === null) start = t;
      var p = Math.min(1, (t - start) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(from + (to - from) * e);
      if (p < 1) el._raf = requestAnimationFrame(step);
    }
    el._raf = requestAnimationFrame(step);
  }

  function debounce(fn, ms) {
    var t;
    return function () { var a = arguments, self = this; clearTimeout(t); t = setTimeout(function () { fn.apply(self, a); }, ms); };
  }

  /* Segmented buttons: <div class="seg" data-seg="name"><button data-v="x">..</button></div> */
  function seg(root, onChange) {
    $$('button', root).forEach(function (b) {
      b.type = 'button';
      b.addEventListener('click', function () {
        setSeg(root, b.getAttribute('data-v'));
        if (onChange) onChange(b.getAttribute('data-v'));
      });
    });
  }
  function setSeg(root, v) {
    $$('button', root).forEach(function (x) { x.setAttribute('aria-pressed', String(x.getAttribute('data-v') === v)); });
    root.setAttribute('data-value', v == null ? '' : v);
  }
  function segValue(root) { var v = root.getAttribute('data-value'); return v === null || v === '' ? null : v; }

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  /* "2026-12-12" -> "Friday, December 12" (local date, no timezone drift). */
  function niceDate(iso, opts) {
    if (!iso) return '';
    var p = iso.split('-');
    if (p.length !== 3) return iso;
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString('en-US', opts || { weekday: 'long', month: 'long', day: 'numeric' });
  }
  function daysBetween(isoA, isoB) {
    function at(iso) { var p = iso.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]).getTime(); }
    return Math.round((at(isoB) - at(isoA)) / 86400000);
  }

  function downloadText(filename, text, type) {
    var blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function pop(el) { if (!el) return; el.classList.remove('is-pop'); void el.offsetWidth; el.classList.add('is-pop'); }


  /* Phone-only pinned bar. Hides itself while the target result is on screen. */
  function peek(label, targetSel, btnText) {
    var target = document.querySelector(targetSel);
    var el = document.createElement('div');
    el.className = 'peek no-print';
    el.innerHTML = '<div><div class="peek__k"></div><div class="peek__v"></div></div><button class="btn btn--primary btn--sm" type="button"></button>';
    el.querySelector('.peek__k').textContent = label;
    el.querySelector('button').textContent = btnText || 'See it';
    el.querySelector('button').addEventListener('click', function () { target.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    document.body.appendChild(el);
    if ('IntersectionObserver' in window && target) {
      new IntersectionObserver(function (es) { el.classList.toggle('is-away', es[0].isIntersecting); }, { threshold: 0.15 }).observe(target);
    }
    return function (text, k) { el.querySelector('.peek__v').textContent = text; if (k) el.querySelector('.peek__k').textContent = k; };
  }

  window.TT = {
    $: $, $$: $$, num: num, money: money, pct: pct, esc: esc, store: store, collect: collect, apply: apply,
    toast: toast, copy: copy, countTo: countTo, debounce: debounce, seg: seg, setSeg: setSeg, segValue: segValue,
    today: today, niceDate: niceDate, daysBetween: daysBetween, downloadText: downloadText, pop: pop,
    ICON_CHECK: ICON_CHECK, peek: peek
  };
})();
