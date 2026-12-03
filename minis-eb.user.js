// ==UserScript==
// @name         Minis · 元素屏蔽器
// @namespace    minis.element.blocker
// @version      2.0.0
// @description  点一下就把网页元素永久藏掉。规则存在 Minis 本地服务，AI 可通过 MCP 管理，也可导出 uBO。
// @author       Minis
// @match        *://*/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      127.0.0.1
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  var API = 'http://127.0.0.1:8892';
  var HOST = (location.hostname || '').toLowerCase();
  var CACHE = 'minis_eb_cache_' + HOST;
  var hasGM = (typeof GM_xmlhttpRequest === 'function');

  /* ---------------- 与服务端通信 ---------------- */
  function req(method, path, body) {
    return new Promise(function (resolve) {
      var url = API + path;
      var data = body ? JSON.stringify(body) : null;
      if (hasGM) {
        GM_xmlhttpRequest({
          method: method, url: url,
          headers: { 'Content-Type': 'application/json' },
          data: data, timeout: 8000,
          onload: function (r) {
            try { resolve(JSON.parse(r.responseText)); }
            catch (e) { resolve({ ok: false, error: 'bad json' }); }
          },
          onerror: function () { resolve({ ok: false, error: 'net' }); },
          ontimeout: function () { resolve({ ok: false, error: 'timeout' }); }
        });
      } else {
        fetch(url, {
          method: method,
          headers: { 'Content-Type': 'application/json' },
          body: data
        }).then(function (r) { return r.json(); })
          .then(resolve)
          .catch(function (e) { resolve({ ok: false, error: String(e) }); });
      }
    });
  }

  /* ---------------- 规则应用 ---------------- */
  var styleEl = null;
  function applyRules(rules) {
    var css = '';
    for (var i = 0; i < rules.length; i++) {
      css += rules[i].sel + '{display:none !important;}\n';
    }
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = '__minis_eb_style';
    }
    if (!styleEl.parentNode) {
      (document.head || document.documentElement).appendChild(styleEl);
    }
    styleEl.textContent = css;
  }

  function loadRules(cb) {
    req('GET', '/rules?host=' + encodeURIComponent(HOST)).then(function (r) {
      if (r && r.ok && Array.isArray(r.rules)) {
        try { GM_setValue(CACHE, JSON.stringify(r.rules)); } catch (e) {}
        applyRules(r.rules);
        if (cb) cb(r.rules, false);
      } else {
        var cached = [];
        try { cached = JSON.parse(GM_getValue(CACHE, '[]')) || []; } catch (e) {}
        applyRules(cached);
        if (cb) cb(cached, true);
      }
    });
  }

  /* ---------------- 选择器生成 ---------------- */
  function validId(s) { return s && /^[A-Za-z][\w\-]*$/.test(s); }
  function safeCls(c) {
    return c && /^[A-Za-z][\w\-]*$/.test(c) && c.length <= 40 && !/^\d/.test(c);
  }
  function cssPath(el) {
    if (!el || el.nodeType !== 1) return '';
    if (validId(el.id)) return '#' + el.id;
    var parts = [], cur = el, depth = 0;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement && depth < 6) {
      if (validId(cur.id)) { parts.unshift('#' + cur.id); break; }
      var sel = cur.tagName.toLowerCase(), cls = [], cl = cur.classList || [];
      for (var i = 0; i < cl.length && cls.length < 2; i++) {
        if (safeCls(cl[i])) cls.push(cl[i]);
      }
      if (cls.length) {
        sel += '.' + cls.join('.');
      } else {
        var p = cur.parentElement;
        if (p) {
          var same = [];
          for (var j = 0; j < p.children.length; j++) {
            if (p.children[j].tagName === cur.tagName) same.push(p.children[j]);
          }
          if (same.length > 1) sel += ':nth-of-type(' + (same.indexOf(cur) + 1) + ')';
        }
      }
      parts.unshift(sel);
      cur = cur.parentElement;
      depth++;
    }
    return parts.join(' > ');
  }
  function countSel(s) {
    try { return document.querySelectorAll(s).length; } catch (e) { return -1; }
  }

  /* ---------------- 样式 ---------------- */
  var UI_CSS = [
    '#__meb_btn{position:fixed;right:12px;bottom:110px;width:46px;height:46px;border-radius:50%;',
    'background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff;font-size:21px;line-height:46px;',
    'text-align:center;z-index:2147483646;box-shadow:0 4px 14px rgba(0,0,0,.4);user-select:none;',
    'cursor:pointer;opacity:.94;font-family:system-ui,sans-serif;touch-action:none}',
    '#__meb_btn:active{transform:scale(.9)}',
    '#__meb_hl{position:fixed;pointer-events:none;z-index:2147483645;border:2px solid #f43f5e;',
    'background:rgba(244,63,94,.18);border-radius:2px;display:none}',
    '#__meb_bar{position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#141821;',
    'color:#e5e7eb;font:13px/1.55 system-ui,sans-serif;padding:11px 13px calc(11px + env(safe-area-inset-bottom));',
    'box-shadow:0 -6px 20px rgba(0,0,0,.5);display:none;max-height:72vh;overflow:auto}',
    '#__meb_bar .t{font-weight:600;font-size:14px;margin-bottom:7px;color:#fff}',
    '#__meb_bar .sel{font:12px/1.45 ui-monospace,monospace;color:#93c5fd;word-break:break-all;',
    'background:#0b0f16;padding:8px;border-radius:6px;margin:6px 0}',
    '#__meb_bar .row{display:flex;gap:8px;margin-top:9px;flex-wrap:wrap}',
    '#__meb_bar button{flex:1;min-width:90px;padding:11px 12px;border:0;border-radius:8px;',
    'font-size:13px;font-weight:600;background:#2a3242;color:#e5e7eb;cursor:pointer}',
    '#__meb_bar button.pri{background:#6366f1;color:#fff}',
    '#__meb_bar button.dan{background:#7f1d1d;color:#fecaca}',
    '#__meb_bar button:disabled{opacity:.4}',
    '#__meb_bar .li{display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid #232a38}',
    '#__meb_bar .li:last-child{border-bottom:0}',
    '#__meb_bar .li .x{flex:1;font:11.5px/1.45 ui-monospace,monospace;color:#cbd5e1;word-break:break-all}',
    '#__meb_bar .li .n{font-size:11px;color:#6b7280;flex:0 0 auto}',
    '#__meb_bar .li .d{flex:0 0 auto;width:32px;height:32px;border-radius:6px;background:#7f1d1d;',
    'color:#fecaca;border:0;font-size:15px;cursor:pointer}',
    '#__meb_bar .empty{color:#6b7280;padding:12px 0}',
    '#__meb_bar .hint{color:#9ca3af;font-size:11px;margin-top:7px}'
  ].join('');

  function injectCss() {
    if (document.getElementById('__meb_css')) return;
    var s = document.createElement('style');
    s.id = '__meb_css';
    s.textContent = UI_CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }

  var btn = null, hl = null, bar = null;
  var picking = false, chain = [], level = 0, curSel = '';

  function ensure() {
    injectCss();
    if (!btn) {
      btn = el('div'); btn.id = '__meb_btn'; btn.textContent = '🚫';
      btn.title = '元素屏蔽器';
      document.body.appendChild(btn);
      bindBtn(btn);
    }
    if (!hl) { hl = el('div'); hl.id = '__meb_hl'; document.body.appendChild(hl); }
    if (!bar) { bar = el('div'); bar.id = '__meb_bar'; document.body.appendChild(bar); }
  }

  function bindBtn(b) {
    var sx = 0, sy = 0, moved = false, t0 = 0;
    b.addEventListener('touchstart', function (e) {
      var t = e.touches[0]; sx = t.clientX; sy = t.clientY; moved = false; t0 = Date.now();
    }, { passive: true });
    b.addEventListener('touchmove', function (e) {
      var t = e.touches[0];
      if (Math.abs(t.clientX - sx) > 12 || Math.abs(t.clientY - sy) > 12) {
        moved = true;
        b.style.right = 'auto'; b.style.bottom = 'auto';
        b.style.left = Math.max(4, Math.min(window.innerWidth - 50, t.clientX - 23)) + 'px';
        b.style.top = Math.max(4, Math.min(window.innerHeight - 50, t.clientY - 23)) + 'px';
      }
    }, { passive: true });
    b.addEventListener('touchend', function (e) {
      if (!moved && Date.now() - t0 < 700) { e.preventDefault(); startPick(); }
    });
    b.addEventListener('click', function (e) {
      e.preventDefault();
      if (!('ontouchstart' in window)) startPick();
    });
  }

  /* ---------------- 点选 ---------------- */
  function startPick() {
    ensure();
    picking = true; level = 0; chain = [];
    hideBar();
    document.addEventListener('touchmove', onMove, { passive: true, capture: true });
    document.addEventListener('click', onTap, true);
    document.addEventListener('mousemove', onMove, true);
    toast('点要屏蔽的元素');
  }

  function stopPick() {
    picking = false;
    document.removeEventListener('touchmove', onMove, { capture: true });
    document.removeEventListener('click', onTap, true);
    document.removeEventListener('mousemove', onMove, true);
    if (hl) hl.style.display = 'none';
  }

  function onMove(e) {
    if (!picking) return;
    var t = (e.touches && e.touches[0]) ? e.touches[0] : e;
    if (typeof t.clientX !== 'number') return;
    paint(document.elementFromPoint(t.clientX, t.clientY));
  }

  function onTap(e) {
    if (!picking) return;
    var t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]) || e;
    var x = typeof t.clientX === 'number' ? t.clientX : e.clientX;
    var y = typeof t.clientY === 'number' ? t.clientY : e.clientY;
    var target = document.elementFromPoint(x, y);
    if (!target) return;
    if (target.closest && target.closest('#__meb_bar, #__meb_btn')) return;
    e.preventDefault(); e.stopPropagation();
    select(target);
  }

  function paint(node) {
    if (!node || node === hl || node === document.body || node === document.documentElement) return;
    if (node.closest && node.closest('#__meb_bar, #__meb_btn')) return;
    var r = node.getBoundingClientRect();
    hl.style.display = 'block';
    hl.style.left = r.left + 'px'; hl.style.top = r.top + 'px';
    hl.style.width = r.width + 'px'; hl.style.height = r.height + 'px';
  }

  function select(node) {
    stopPick();
    chain = [];
    var c = node;
    for (var i = 0; i < 6 && c && c !== document.body; i++) { chain.push(c); c = c.parentElement; }
    level = 0;
    showConfirm();
  }

  function showConfirm() {
    ensure();
    var node = chain[level];
    if (!node) return;
    curSel = cssPath(node);
    var n = countSel(curSel);
    var r = node.getBoundingClientRect();
    paint(node);

    bar.innerHTML = '';
    bar.appendChild(el('div', 't', '屏蔽这个元素？'));
    bar.appendChild(el('div', 'sel', curSel));
    bar.appendChild(el('div', 'hint',
      node.tagName.toLowerCase() + ' · 高 ' + Math.round(r.height) +
      'px · 该选择器命中 ' + n + ' 个元素'));

    var row = el('div', 'row');
    var up = el('button', '', '上一层');
    up.disabled = level >= chain.length - 1;
    up.addEventListener('click', function () { level++; showConfirm(); });
    row.appendChild(up);

    var ok = el('button', 'pri', '屏蔽');
    ok.addEventListener('click', function () { confirmBlock(); });
    row.appendChild(ok);

    var cancel = el('button', '', '取消');
    cancel.addEventListener('click', function () {
      hideBar(); if (hl) hl.style.display = 'none';
    });
    row.appendChild(cancel);

    bar.appendChild(row);
    bar.appendChild(el('div', 'hint', '选大了点「上一层」；选小了重新点 🚫。'));
    bar.style.display = 'block';
  }

  function confirmBlock() {
    var sel = curSel;
    req('POST', '/pick', { host: HOST, sel: sel }).then(function (r) {
      if (r && r.ok) {
        hideBar();
        if (hl) hl.style.display = 'none';
        loadRules(function (rules) {
          toast(r.status === 'exists' ? '这条规则已存在' : '已屏蔽（共 ' + rules.length + ' 条）');
        });
      } else {
        toast('保存失败：' + ((r && r.error) || '服务未启动'));
      }
    });
  }

  /* ---------------- 规则面板 ---------------- */
  function showPanel() {
    ensure();
    stopPick();
    loadRules(function (rules, offline) {
      bar.innerHTML = '';
      bar.appendChild(el('div', 't', '本页规则 · ' + HOST));
      if (offline) bar.appendChild(el('div', 'hint', '⚠ 连不上本地服务，显示的是缓存'));

      if (!rules.length) {
        bar.appendChild(el('div', 'empty', '这个网站还没有规则。点 🚫 选元素。'));
      } else {
        rules.forEach(function (r) {
          var li = el('div', 'li');
          li.appendChild(el('div', 'x', r.sel));
          li.appendChild(el('div', 'n', countSel(r.sel) + '个'));
          var del = el('button', 'd', '🗑');
          del.addEventListener('click', function () {
            req('POST', '/rm', { id: r.id }).then(function () {
              loadRules(function (rs) { bar.style.display = 'none'; showPanel(); });
              toast('已删除');
            });
          });
          li.appendChild(del);
          bar.appendChild(li);
        });
      }

      var row = el('div', 'row');
      var pick = el('button', 'pri', '选元素');
      pick.addEventListener('click', function () { hideBar(); startPick(); });
      row.appendChild(pick);

      var close = el('button', '', '关闭');
      close.addEventListener('click', hideBar);
      row.appendChild(close);
      bar.appendChild(row);

      if (rules.length) {
        var row2 = el('div', 'row');
        var all = el('button', 'dan', '清空本网站');
        all.addEventListener('click', function () {
          if (all.dataset.sure !== '1') {
            all.dataset.sure = '1';
            all.textContent = '再点一次确认清空';
            return;
          }
          req('POST', '/clear', { host: HOST }).then(function () {
            loadRules(function () { showPanel(); });
            toast('已清空');
          });
        });
        row2.appendChild(all);
        bar.appendChild(row2);
      }

      bar.appendChild(el('div', 'hint', '规则存在 Minis 本地，可导出成 uBO，也能被 AI 通过 MCP 管理。'));
      bar.style.display = 'block';
    });
  }

  function hideBar() { if (bar) bar.style.display = 'none'; }

  /* ---------------- toast ---------------- */
  var tTimer = null;
  function toast(msg) {
    var t = document.getElementById('__meb_toast');
    if (!t) {
      t = document.createElement('div');
      t.id = '__meb_toast';
      t.style.cssText = 'position:fixed;left:50%;bottom:170px;transform:translateX(-50%);' +
        'z-index:2147483647;background:rgba(20,24,33,.97);color:#e5e7eb;font:13px system-ui,sans-serif;' +
        'padding:10px 17px;border-radius:20px;box-shadow:0 4px 16px rgba(0,0,0,.45);pointer-events:none;' +
        'opacity:0;transition:opacity .18s;max-width:80vw;text-align:center';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.opacity = '1';
    clearTimeout(tTimer);
    tTimer = setTimeout(function () { t.style.opacity = '0'; }, 2000);
  }

  /* ---------------- 菜单 / 启动 ---------------- */
  function initMenu() {
    try {
      GM_registerMenuCommand('管理本页规则', showPanel);
      GM_registerMenuCommand('开始选元素', startPick);
    } catch (e) {}
  }

  function boot() {
    if (!document.body) { setTimeout(boot, 300); return; }
    ensure();
    initMenu();
    loadRules();
    try {
      window.__minisEB = {
        cssPath: cssPath, showPanel: showPanel, startPick: startPick,
        host: HOST, reload: function () { loadRules(); }
      };
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
