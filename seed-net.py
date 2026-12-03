#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""一次性灌入基础网络层广告规则。重复执行安全（已存在会跳过）。"""
import json
import urllib.request

API = 'http://127.0.0.1:8892/net/add'

RULES = [
    # ---------- 通用广告/追踪域名 ----------
    ('||doubleclick.net^', 'Google 广告'),
    ('||googlesyndication.com^', 'Google 广告'),
    ('||googleadservices.com^', 'Google 广告'),
    ('||googletagmanager.com^', '埋点（可关）'),
    ('||google-analytics.com^', '统计'),
    ('||adservice.google.com^', 'Google 广告'),
    ('||amazon-adsystem.com^', 'Amazon 广告'),
    ('||adsrvr.org^', '程序化广告'),
    ('||criteo.com^', '重定向广告'),
    ('||criteo.net^', '重定向广告'),
    ('||taboola.com^', '内容推荐广告'),
    ('||outbrain.com^', '内容推荐广告'),
    ('||pubmatic.com^', '程序化广告'),
    ('||rubiconproject.com^', '程序化广告'),
    ('||scorecardresearch.com^', '统计'),
    ('||quantserve.com^', '统计'),
    ('||moatads.com^', '广告监测'),
    ('||adnxs.com^', '程序化广告'),

    # ---------- 国内常见广告域 ----------
    ('||cpro.baidu.com^', '百度联盟广告'),
    ('||pos.baidu.com^', '百度联盟广告'),
    ('||cbjs.baidu.com^', '百度联盟'),
    ('||eclick.baidu.com^', '百度点击统计'),
    ('||baidustatic.com/js/baidu.js', '百度统计'),
    ('||hm.baidu.com^', '百度统计'),
    ('||tanx.com^', '阿里妈妈广告'),
    ('||alimama.com^', '阿里妈妈'),
    ('||gdt.qq.com^', '腾讯广点通'),
    ('||e.qq.com^', '腾讯广告'),
    ('||l.qq.com^', '腾讯广告'),
    ('||pingjs.qq.com^', '腾讯统计'),
    ('||adsmind.com^', '微博广告'),
    ('||sinaads.cn^', '新浪广告'),
    ('||growingio.com^', '埋点'),
    ('||umeng.com^', '友盟统计'),
    ('||umengcloud.com^', '友盟统计'),
    ('||cnzz.com^', 'CNZZ 统计'),
    ('||51.la^', '统计'),
    ('||mc.yandex.ru^', 'Yandex 统计'),

    # ---------- 移动端广告 SDK ----------
    ('||pangle.io^', '穿山甲广告'),
    ('||pangolin-sdk-toutiao.com^', '穿山甲广告'),
    ('||gromore.cn^', '穿山甲广告'),
    ('||admaster.com.cn^', '广告监测'),
    ('||miaozhen.com^', '广告监测'),

    # ---------- 白名单（宁可漏拦，不可误伤） ----------
    ('@@||bilibili.com^', 'B站主站放行'),
    ('@@||hdslb.com^', 'B站静态资源'),
    ('@@||bilivideo.com^', 'B站视频流'),
    ('@@||bilivideo.cn^', 'B站视频流'),
    ('@@||biliapi.net^', 'B站接口'),
    ('@@||biliapi.com^', 'B站接口'),
    ('@@||zhihu.com^', '知乎放行'),
    ('@@||zhimg.com^', '知乎图片'),
    ('@@||jd.com^', '京东放行'),
    ('@@||taobao.com^', '淘宝放行'),
    ('@@||tmall.com^', '天猫放行'),
    ('@@||alicdn.com^', '阿里 CDN'),
    ('@@||weixin.qq.com^', '微信放行'),
    ('@@||qq.com^', '腾讯放行'),
]


def post(line, note):
    data = json.dumps({'line': line, 'note': note}).encode()
    req = urllib.request.Request(API, data=data,
                                 headers={'Content-Type': 'application/json'})
    op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with op.open(req, timeout=8) as r:
            return json.loads(r.read().decode())
    except Exception as e:
        return {'ok': False, 'error': str(e)[:60]}


def main():
    added = skipped = failed = 0
    for line, note in RULES:
        r = post(line, note)
        if not r.get('ok'):
            failed += 1
            print('  失败 %-40s %s' % (line, r.get('error')))
        elif r.get('status') == 'added':
            added += 1
        else:
            skipped += 1
    print('新增 %d / 已有 %d / 失败 %d  总计 %d'
          % (added, skipped, failed, added + skipped + failed))


if __name__ == '__main__':
    main()
