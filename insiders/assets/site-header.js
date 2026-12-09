/* Mobile menu for the shared Insiders header (same behavior as the main site). */
(function () {
  var toggle = document.getElementById('ttlToggle');
  var overlay = document.getElementById('ttlOverlay');
  var close = document.getElementById('ttlClose');
  if (!toggle || !overlay || !close) return;
  function open() { overlay.classList.add('is-open'); toggle.setAttribute('aria-expanded', 'true'); close.focus(); }
  function shut() { overlay.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); }
  toggle.addEventListener('click', open);
  close.addEventListener('click', shut);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && overlay.classList.contains('is-open')) shut(); });
  overlay.querySelectorAll('a').forEach(function (a) { a.addEventListener('click', function () { overlay.classList.remove('is-open'); }); });
})();
