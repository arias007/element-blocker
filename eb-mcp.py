#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
eb-mcp.py — 元素屏蔽规则的 MCP 服务器（stdio）

让 AI 能直接增删改查元素屏蔽规则，不用点浏览器。

暴露的工具：
  eb_list     列规则（可按域名过滤）
  eb_add      加一条规则
  eb_remove   删一条
  eb_clear    清空某站点
  eb_preview  用选择器数一下命中多少元素（走桥，可选）
  eb_export   导出 uBO 格式
  eb_hosts    列出有规则的站点

规则存 /var/minis/shared/element-blocker/rules.json，与 ebd.py 共用同一个文件。
协议：MCP over stdio (JSON-RPC 2.0, line-delimited)
"""
import json
import os
import sys
import time
import uuid

BASE = '/var/minis/shared/element-blocker'
RULES = os.path.join(BASE, 'rules.json')

# 注意：stdout 是 MCP 通道，日志一律走 stderr
def log(*a):
    print(*a, file=sys.stderr, flush=True)


def load():
    try:
        with open(RULES, 'r', encoding='utf-8') as f:
            d = json.load(f)
        if isinstance(d, dict) and isinstance(d.get('rules'), list):
            return d
    except Exception:
        pass
    return {'rules': []}


def save(d):
    os.makedirs(BASE, exist_ok=True)
    with open(RULES, 'w', encoding='utf-8') as f:
        json.dump(d, f, ensure_ascii=False, indent=1)


def host_match(rule_host, page_host):
    if not rule_host or not page_host:
        return False
    if rule_host == page_host:
        return True
    if rule_host.startswith('*.'):
        return page_host.endswith(rule_host[1:])
    return page_host.endswith('.' + rule_host)


# ---------------- 工具实现 ----------------

def t_list(args):
    host = (args.get('host') or '').strip().lower()
    d = load()
    rules = d['rules']
    if host:
        rules = [r for r in rules if host_match(r.get('host', ''), host)]
    if args.get('compact'):
        return '\n'.join('%s##%s' % (r['host'], r['sel']) for r in rules) or '(空)'
    return json.dumps({'count': len(rules), 'rules': rules}, ensure_ascii=False, indent=1)


def t_add(args):
    host = (args.get('host') or '').strip().lower()
    sel = (args.get('sel') or '').strip()
    if not host or not sel:
        return '错误：host 和 sel 都必须提供'
    d = load()
    for r in d['rules']:
        if r['host'] == host and r['sel'] == sel:
            return '已存在，id=%s' % r['id']
    rid = uuid.uuid4().hex[:10]
    d['rules'].append({
        'id': rid, 'host': host, 'sel': sel,
        'note': (args.get('note') or '')[:120], 'src': 'mcp',
        't': int(time.time()),
    })
    save(d)
    return '已添加 id=%s  共 %d 条\n%s##%s' % (rid, len(d['rules']), host, sel)


def t_remove(args):
    rid = (args.get('id') or '').strip()
    if not rid:
        return '错误：需要 id（可先用 eb_list 查）'
    d = load()
    before = len(d['rules'])
    gone = [r for r in d['rules'] if r['id'] == rid]
    d['rules'] = [r for r in d['rules'] if r['id'] != rid]
    save(d)
    if not gone:
        return '没找到 id=%s' % rid
    return '已删除 %s##%s，剩 %d 条' % (gone[0]['host'], gone[0]['sel'], len(d['rules']))


def t_clear(args):
    host = (args.get('host') or '').strip().lower()
    if not host:
        return '错误：需要 host'
    d = load()
    before = len(d['rules'])
    d['rules'] = [r for r in d['rules'] if r.get('host') != host]
    save(d)
    return '已清空 %s，删除 %d 条，剩 %d 条' % (host, before - len(d['rules']), len(d['rules']))


def t_export(args):
    host = (args.get('host') or '').strip().lower()
    d = load()
    out = ['! Minis 元素屏蔽器 · 导出 ' + time.strftime('%Y-%m-%d %H:%M')]
    for r in d['rules']:
        if host and r.get('host') != host:
            continue
        out.append('%s##%s' % (r['host'], r['sel']))
    return '\n'.join(out)


def t_hosts(args):
    d = load()
    cnt = {}
    for r in d['rules']:
        cnt[r['host']] = cnt.get(r['host'], 0) + 1
    if not cnt:
        return '(还没有任何规则)'
    return '\n'.join('%-34s %d 条' % (h, n)
                     for h, n in sorted(cnt.items(), key=lambda x: -x[1]))


TOOLS = {
    'eb_list': {
        'fn': t_list,
        'desc': '列出元素屏蔽规则。可按域名过滤（父域会自动包含子域）。compact=true 只返回 uBO 格式行。',
        'schema': {
            'type': 'object',
            'properties': {
                'host': {'type': 'string', 'description': '按域名过滤，如 m.bilibili.com'},
                'compact': {'type': 'boolean', 'description': '只输出 域名##选择器 格式'},
            },
        },
    },
    'eb_add': {
        'fn': t_add,
        'desc': '添加一条元素屏蔽规则。选择器用 CSS 语法，如 .ad-banner 或 div.recommend > a。',
        'schema': {
            'type': 'object',
            'properties': {
                'host': {'type': 'string', 'description': '域名，如 m.bilibili.com'},
                'sel': {'type': 'string', 'description': 'CSS 选择器'},
                'note': {'type': 'string', 'description': '备注，说明为什么屏蔽'},
            },
            'required': ['host', 'sel'],
        },
    },
    'eb_remove': {
        'fn': t_remove,
        'desc': '按 id 删除一条规则。id 从 eb_list 获取。',
        'schema': {
            'type': 'object',
            'properties': {'id': {'type': 'string', 'description': '规则 id'}},
            'required': ['id'],
        },
    },
    'eb_clear': {
        'fn': t_clear,
        'desc': '清空某个域名的所有规则。',
        'schema': {
            'type': 'object',
            'properties': {'host': {'type': 'string', 'description': '域名'}},
            'required': ['host'],
        },
    },
    'eb_export': {
        'fn': t_export,
        'desc': '导出 uBO / AdGuard 通用格式的规则文本，可直接粘进 uBO「我的过滤器」。',
        'schema': {
            'type': 'object',
            'properties': {'host': {'type': 'string', 'description': '只导这个域名（可选）'}},
        },
    },
    'eb_hosts': {
        'fn': t_hosts,
        'desc': '列出所有有规则的域名及各有多少条。',
        'schema': {'type': 'object', 'properties': {}},
    },
}


# ---------------- MCP 协议 ----------------

def send(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + '\n')
    sys.stdout.flush()


def reply(mid, result=None, error=None):
    m = {'jsonrpc': '2.0', 'id': mid}
    if error is not None:
        m['error'] = error
    else:
        m['result'] = result
    send(m)


def handle(msg):
    mid = msg.get('id')
    method = msg.get('method')
    params = msg.get('params') or {}

    if method == 'initialize':
        return reply(mid, {
            'protocolVersion': params.get('protocolVersion', '2024-11-05'),
            'capabilities': {'tools': {}},
            'serverInfo': {'name': 'minis-element-blocker', 'version': '1.0.0'},
        })

    if method == 'notifications/initialized':
        return None

    if method == 'tools/list':
        return reply(mid, {'tools': [
            {'name': k, 'description': v['desc'], 'inputSchema': v['schema']}
            for k, v in TOOLS.items()
        ]})

    if method == 'tools/call':
        name = params.get('name')
        args = params.get('arguments') or {}
        t = TOOLS.get(name)
        if not t:
            return reply(mid, {'content': [{'type': 'text', 'text': '未知工具: %s' % name}],
                               'isError': True})
        try:
            out = t['fn'](args)
            return reply(mid, {'content': [{'type': 'text', 'text': str(out)}]})
        except Exception as e:
            return reply(mid, {'content': [{'type': 'text', 'text': '执行出错: %s' % e}],
                               'isError': True})

    if method in ('ping',):
        return reply(mid, {})

    if method == 'resources/list':
        return reply(mid, {'resources': []})

    if method == 'prompts/list':
        return reply(mid, {'prompts': []})

    if mid is not None:
        return reply(mid, error={'code': -32601, 'message': 'method not found: %s' % method})
    return None


def main():
    log('[eb-mcp] started, rules=%s' % RULES)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except Exception as e:
            log('[eb-mcp] bad json: %s' % e)
            continue
        try:
            handle(msg)
        except Exception as e:
            log('[eb-mcp] handle error: %s' % e)
            mid = msg.get('id')
            if mid is not None:
                reply(mid, error={'code': -32603, 'message': str(e)})


if __name__ == '__main__':
    main()
