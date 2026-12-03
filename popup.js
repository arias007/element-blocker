/* Minis 桥 popup — 精简状态 + 元素屏蔽入口 */
(function () {
  'use strict';

  var API = 'http://127.0.0.1:8892';
  var $ = function (id) { return document.getElementById(id); };

  var tab = null;

  function hostOf(url) {
    try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ''; }
  }

  function setState(on, text) {
    var d = $('d');
    d.className = 'dot ' + (on ? 'on' : 'off');
    $('st').textContent = text;
  }

  /* ---------- 桥状态（一句话） ---------- */
  function checkBridge() {
    var x = new XMLHttpRequest();
    x.open('GET', 'http://127.0.0.1:8891/', true);
    x.timeout = 1500;
    x.onload = function () {
      var ok = x.status === 200;
      setState(ok, ok ? '已连接' : '桥未响应');
    };
    x.onerror = x.ontimeout = function () { setState(false, 'Minis 未开'); };
    try { x.send(); } catch (e) { setState(false, 'Minis 未开'); }
  }

  /* ---------- 规则 ---------- */
  function loadRules(cb) {
    if (!tab) return cb([]);
    var host = hostOf(tab.url);
    if (!host) return cb([]);
    var x = new XMLHttpRequest();
    x.open('GET', API + '/rules?host=' + encodeURIComponent(host), true);
    x.timeout = 2500;
    x.onload = function () {
      try {
        var d = JSON.parse(x.responseText);
        cb((d && d.rules) || []);
      } catch (e) { cb([]); }
    };
    x.onerror = x.ontimeout = function () { cb(null); };  // null = 服务没起
    try { x.send(); } catch (e) { cb(null); }
  }

  function renderList(rules) {
    var box = $('list');
    if (rules === null) {
      box.innerHTML = '<div class="empty">Minis 服务未启动</div>';
      $('hint').textContent = 'sh /var/minis/shared/element-blocker/ebd-ensure.sh ensure';
      return;
    }
    if (!rules.length) {
      box.innerHTML = '<div class="empty">这个网站还没有规则</div>';
      return;
    }
    box.innerHTML = '';
    rules.forEach(function (r) {
      var li = document.createElement('div');
      li.className = 'li';
      var s = document.createElement('div');
      s.className = 's';
      s.textContent = r.sel;
      var b = document.createElement('button');
      b.className = 'x';
      b.textContent = '🗑';
      b.title = '删除这条';
      b.onclick = function () { removeRule(r.id); };
      li.appendChild(s);
      li.appendChild(b);
      box.appendChild(li);
    });
  }

  function removeRule(id) {
    var x = new XMLHttpRequest();
    x.open('POST', API + '/rm', true);
    x.setRequestHeader('Content-Type', 'application/json');
    x.onload = function () {
      refresh();
      // 让页面立刻恢复
      injectIntoPage('window.__minisEB && window.__minisEB.reload()');
    };
    x.send(JSON.stringify({ id: id }));
  }

  function refresh() {
    loadRules(function (rules) {
      var n = rules === null ? '?' : rules.length;
      $('n').textContent = n;
      renderList(rules);
      if (rules && rules.length) {
        $('picksub').textContent = '已屏蔽 ' + rules.length + ' 处';
      } else {
        $('picksub').textContent = '点网页上的元素把它藏掉';
      }
    });
  }

  /* ---------- 在页面里执行 ---------- */
  function injectIntoPage(code) {
    if (!tab || !tab.id) return;
    try {
      browser.tabs.executeScript(tab.id, { code: code, runAt: 'document_idle' })
        .catch(function () {});
    } catch (e) {
      try { chrome.tabs.executeScript(tab.id, { code: code }); } catch (e2) {}
    }
  }

  /* ---------- 事件 ---------- */
  $('pick').onclick = function () {
    injectIntoPage(
      'if (window.__minisEB) { window.__minisEB.startPick(); } ' +
      'else { alert("这个页面还没注入屏蔽器，刷新一次再试"); }'
    );
    window.close();
  };

  $('rules').onclick = function () {
    $('list').classList.toggle('show');
  };

  $('panel').onclick = function () {
    var host = tab ? hostOf(tab.url) : '';
    var url = API + '/panel' + (host ? '?host=' + encodeURIComponent(host) : '');
    try { browser.tabs.create({ url: url }); } catch (e) {}
    window.close();
  };

  /* ---------- 启动 ---------- */
  function boot() {
    $('ver').textContent = 'v' + (browser.runtime.getManifest().version || '');

    var q = browser.tabs.query({ active: true, currentWindow: true });
    q.then(function (tabs) {
      tab = tabs && tabs[0];
      refresh();
    }).catch(function () { refresh(); });

    checkBridge();

    /* 打开面板 = 顺手让扩展重拉一次网络规则，改完规则立刻生效 */
    try {
      browser.runtime.sendMessage({ cmd: 'netblock', action: 'reload' })
        .catch(function () {});
    } catch (e) {}
  }

  boot();
})();
