/* main.js — تم، ناوبری، نوار پیشرفت، آشکارسازی هنگام اسکرول، تب‌ها */
(function () {
  'use strict';

  /* ------------------------------- theme ------------------------------- */
  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem('gitops-theme'); } catch (e) {}
  if (saved) root.setAttribute('data-theme', saved);

  var themeBtn = document.getElementById('themeBtn');
  themeBtn.addEventListener('click', function () {
    var dark = root.getAttribute('data-theme') === 'dark' ||
      (!root.hasAttribute('data-theme') &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    var next = dark ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('gitops-theme', next); } catch (e) {}
    if (window.Wires) window.Wires.redraw();
  });

  /* -------------------------------- nav -------------------------------- */
  var nav = document.getElementById('nav');
  document.getElementById('menuBtn').addEventListener('click', function () {
    nav.classList.toggle('open');
  });
  nav.addEventListener('click', function (e) {
    if (e.target.tagName === 'A') nav.classList.remove('open');
  });

  /* ------------------------------ progress ----------------------------- */
  var bar = document.getElementById('progressBar');
  function tick() {
    var h = document.documentElement;
    var max = h.scrollHeight - h.clientHeight;
    bar.style.width = (max > 0 ? (h.scrollTop / max) * 100 : 0) + '%';
  }
  document.addEventListener('scroll', tick, { passive: true });
  tick();

  /* ------------------------------- reveal ------------------------------ */
  var rises = document.querySelectorAll('.rise');
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (list) {
      list.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('seen'); io.unobserve(en.target); }
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -50px 0px' });
    rises.forEach(function (el) { io.observe(el); });
  } else {
    rises.forEach(function (el) { el.classList.add('seen'); });
  }

  /* --------------------------- active section -------------------------- */
  var links = [].slice.call(document.querySelectorAll('.nav a'));
  var sections = links.map(function (a) {
    return document.querySelector(a.getAttribute('href'));
  }).filter(Boolean);

  if ('IntersectionObserver' in window && sections.length) {
    var spy = new IntersectionObserver(function (list) {
      list.forEach(function (en) {
        if (!en.isIntersecting) return;
        links.forEach(function (a) {
          a.classList.toggle('on', a.getAttribute('href') === '#' + en.target.id);
        });
      });
    }, { rootMargin: '-42% 0px -52% 0px' });
    sections.forEach(function (s) { spy.observe(s); });
  }

  /* -------------------------------- tabs ------------------------------- */
  var bar2 = document.querySelector('.tabbar');
  if (bar2) {
    bar2.addEventListener('click', function (e) {
      var btn = e.target.closest('.tabbtn');
      if (!btn) return;
      var key = btn.dataset.tab;
      bar2.querySelectorAll('.tabbtn').forEach(function (b) {
        b.setAttribute('aria-selected', String(b === btn));
      });
      document.querySelectorAll('.tabpane').forEach(function (p) {
        p.hidden = p.dataset.pane !== key;
      });
    });
  }
})();
