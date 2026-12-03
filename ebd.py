#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ebd.py — 元素屏蔽器的本地服务（Elements Block Daemon）

职责：
  1. 存规则（按域名）到 rules.json
  2. 给油猴脚本/扩展提供 HTTP 接口（带 CORS，页面可直接 fetch）
  3. 接收页面里点选的元素，落成规则

端口 127.0.0.1:8892
接口：
  GET  /health                 → {ok, rules:n}
  GET  /rules[?host=x.com]     → {ok, rules:[{id,host,sel,note,src,t}]}
  POST /add    {host,sel,note} → {ok,id}
  POST /pick   {host,sel,note} → {ok,id}   页面点选回传
  POST /rm     {id}            → {ok}
  POST /clear  {host}          → {ok,n}
  GET  /ubo[?host=x.com]       → text/plain  uBO 格式规则
  GET  /eb.user.js             → 下发油猴脚本本体
  GET  /panel?host=x.com       → 手机上可开的规则管理页

规则文件：/var/minis/shared/element-blocker/rules.json
"""
import json
import os
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

PORT = int(os.environ.get('EB_PORT', '8892'))
BASE = '/var/minis/shared/element-blocker'
RULES = os.path.join(BASE, 'rules.json')
USERJS = os.path.join(BASE, 'minis-eb.user.js')
LOCK = threading.Lock()


def ensure_dir():
    os.makedirs(BASE, exist_ok=True)


def load():
    ensure_dir()
    try:
        with open(RULES, 'r', encoding='utf-8') as f:
            d = json.load(f)
        if isinstance(d, dict) and isinstance(d.get('rules'), list):
            return d
    except Exception:
        pass
    return {'rules': []}


def save(d):
    ensure_dir()
    with open(RULES, 'w', encoding='utf-8') as f:
        json.dump(d, f, ensure_ascii=False, indent=1)


def add_rule(host, sel, note='', src='api'):
    host = (host or '').strip().lower()
    sel = (sel or '').strip()
    if not host or not sel:
        return None, 'host/sel 不能为空'
    with LOCK:
        d = load()
        for r in d['rules']:
            if r.get('host') == host and r.get('sel') == sel:
                return r.get('id'), 'exists'
        rid = uuid.uuid4().hex[:10]
        d['rules'].append({
            'id': rid, 'host': host, 'sel': sel,
            'note': (note or '')[:120], 'src': src, 't': int(time.time()),
        })
        save(d)
        return rid, 'added'


def rm_rule(rid):
    with LOCK:
        d = load()
        before = len(d['rules'])
        d['rules'] = [r for r in d['rules'] if r.get('id') != rid]
        save(d)
        return before - len(d['rules'])


def clear_host(host):
    host = (host or '').strip().lower()
    with LOCK:
        d = load()
        before = len(d['rules'])
        d['rules'] = [r for r in d['rules'] if r.get('host') != host]
        save(d)
        return before - len(d['rules'])


def host_match(rule_host, page_host):
    """规则域名匹配：精确、或规则是父域（a.com 匹配 x.a.com）"""
    if not rule_host or not page_host:
        return False
    if rule_host == page_host:
        return True
    if rule_host.startswith('*.'):
        return page_host.endswith(rule_host[1:])
    return page_host.endswith('.' + rule_host)


def add_net(line, note=''):
    with LOCK:
        d = load()
        net = d.setdefault('net', [])
        for r in net:
            if r.get('line') == line:
                return r.get('id'), 'exists'
        rid = uuid.uuid4().hex[:10]
        net.append({'id': rid, 'line': line, 'note': (note or '')[:120],
                    'enabled': True, 't': int(time.time())})
        save(d)
        return rid, 'added'


def rm_net(rid='', line=''):
    with LOCK:
        d = load()
        net = d.get('net', [])
        before = len(net)
        d['net'] = [r for r in net
                    if not ((rid and r.get('id') == rid) or (line and r.get('line') == line))]
        save(d)
        return before - len(d['net'])


def load_netblock():
    """把 net 规则渲染成 uBO 子集文本，给扩展 webRequest 用"""
    d = load()
    out = ['! Minis 桥 · 网络层规则 ' + time.strftime('%Y-%m-%d %H:%M')]
    for r in d.get('net', []):
        if r.get('enabled', True) and r.get('line'):
            out.append(r['line'])
    return '\n'.join(out) + '\n'


class H(BaseHTTPRequestHandler):
    server_version = 'ebd/1.0'

    def log_message(self, fmt, *args):
        pass

    # ---------- 工具 ----------
    def _cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Max-Age', '86400')

    def _json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    def _text(self, txt, ctype='text/plain; charset=utf-8', code=200):
        body = txt.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get('Content-Length') or 0)
        if not n:
            return {}
        raw = self.rfile.read(n)
        try:
            return json.loads(raw.decode('utf-8', 'replace'))
        except Exception:
            return {}

    # ---------- 路由 ----------
    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_GET(self):
        u = urlparse(self.path)
        p = u.path
        q = parse_qs(u.query)

        if p == '/health':
            d = load()
            return self._json({'ok': True, 'rules': len(d['rules']), 'port': PORT})

        if p == '/rules':
            d = load()
            rules = d['rules']
            host = (q.get('host') or [''])[0].lower()
            if host:
                rules = [r for r in rules if host_match(r.get('host', ''), host)]
            return self._json({'ok': True, 'count': len(rules), 'rules': rules})

        if p == '/ubo':
            d = load()
            host = (q.get('host') or [''])[0].lower()
            out = ['! Minis 元素屏蔽器 · 导出 ' + time.strftime('%Y-%m-%d %H:%M')]
            for r in d['rules']:
                if host and r.get('host') != host:
                    continue
                out.append('%s##%s' % (r.get('host'), r.get('sel')))
            return self._text('\n'.join(out) + '\n')

        if p == '/eb.user.js':
            try:
                with open(USERJS, 'r', encoding='utf-8') as f:
                    return self._text(f.read(), 'application/javascript; charset=utf-8')
            except Exception as e:
                return self._text('// not found: %s' % e, 'application/javascript', 404)

        if p == '/netblock':
            # 供浏览器扩展 webRequest 使用的网络层规则（uBO 子集语法）
            return self._text(load_netblock())

        if p == '/netblock.json':
            d = load()
            return self._json({'ok': True,
                               'count': len(d.get('net', [])),
                               'rules': d.get('net', [])})

        if p == '/panel':
            host = (q.get('host') or [''])[0]
            return self._text(render_panel(host), 'text/html; charset=utf-8')

        return self._json({'ok': False, 'error': 'no route'}, 404)

    def do_POST(self):
        p = urlparse(self.path).path
        b = self._body()

        if p in ('/add', '/pick'):
            rid, st = add_rule(b.get('host'), b.get('sel'), b.get('note', ''),
                               'pick' if p == '/pick' else 'api')
            if rid is None:
                return self._json({'ok': False, 'error': st}, 400)
            n = len(load()['rules'])
            return self._json({'ok': True, 'id': rid, 'status': st, 'rules': n})

        if p == '/rm':
            rid = (b.get('id') or '').strip()
            if not rid:
                return self._json({'ok': False, 'error': '缺 id'}, 400)
            n = rm_rule(rid)
            return self._json({'ok': True, 'removed': n, 'rules': len(load()['rules'])})

        if p == '/clear':
            host = (b.get('host') or '').strip()
            if not host:
                return self._json({'ok': False, 'error': '缺 host'}, 400)
            n = clear_host(host)
            return self._json({'ok': True, 'removed': n, 'rules': len(load()['rules'])})

        if p == '/net/add':
            line = (b.get('line') or '').strip()
            if not line:
                return self._json({'ok': False, 'error': '缺 line'}, 400)
            rid, st = add_net(line, b.get('note', ''))
            return self._json({'ok': True, 'id': rid, 'status': st,
                               'count': len(load().get('net', []))})

        if p == '/net/rm':
            rid = (b.get('id') or '').strip()
            line = (b.get('line') or '').strip()
            n = rm_net(rid, line)
            return self._json({'ok': True, 'removed': n,
                               'count': len(load().get('net', []))})

        return self._json({'ok': False, 'error': 'no route'}, 404)


def render_panel(host):
    """极简规则管理页，手机上直接开"""
    d = load()
    rules = [r for r in d['rules'] if (not host) or host_match(r['host'], host)]
    rows = []
    for r in rules:
        rows.append(
            '<tr><td class="h">%s</td><td class="s">%s</td>'
            '<td><button onclick="rm(\'%s\')">删</button></td></tr>'
            % (r['host'], r['sel'].replace('<', '&lt;'), r['id'])
        )
    if not rows:
        rows.append('<tr><td colspan="3" class="e">还没有规则</td></tr>')
    return """<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>元素屏蔽规则</title><style>
body{background:#0d1117;color:#e6edf3;font:14px/1.6 system-ui,sans-serif;margin:0;padding:14px}
h3{margin:0 0 4px;font-size:16px}
.sub{color:#7d8590;font-size:12px;margin-bottom:12px}
table{width:100%%;border-collapse:collapse}
td{padding:8px 6px;border-bottom:1px solid #21262d;vertical-align:top}
.h{color:#79c0ff;font-size:12px;white-space:nowrap}
.s{font-family:ui-monospace,monospace;font-size:11px;color:#c9d1d9;word-break:break-all}
.e{color:#7d8590;text-align:center;padding:20px}
button{background:#7f1d1d;color:#fecaca;border:0;border-radius:5px;padding:6px 12px;font-size:12px}
</style></head><body>
<h3>元素屏蔽规则</h3>
<div class="sub">共 %d 条 %s</div>
<table>%s</table>
<script>
function rm(id){
  if(!confirm('删除这条规则？'))return;
  fetch('/rm',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id:id})}).then(function(){location.reload()});
}
</script></body></html>""" % (
        len(rules),
        ('· ' + host) if host else '· 全部',
        ''.join(rows),
    )


def main():
    ensure_dir()
    srv = ThreadingHTTPServer(('127.0.0.1', PORT), H)
    print('ebd on 127.0.0.1:%d  rules=%s' % (PORT, RULES), flush=True)
    srv.serve_forever()


if __name__ == '__main__':
    main()
