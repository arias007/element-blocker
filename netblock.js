/* ==========================================================================
   网络层广告拦截（webRequest，扩展权限才有的能力，油猴拿不到）
   规则源：Minis 本地服务 8892 的 /netblock
   规则格式（uBO/AdGuard 子集）：
     ||ads.example.com^           域名拦截
     ||example.com/ads/*          路径通配
     /banner/ad_                  子串匹配
     *://x.com/*popup*            通配
     @@||safe.com^                白名单
   文件末尾挂到 background.js —— 必须在 connect() 之前声明
   ========================================================================== */
const NB_API = 'http://127.0.0.1:8892/netblock';
let nbRules = [];          // [{re:RegExp, allow:bool}]
let nbRaw = [];            // 原始文本，便于命中统计
let nbHits = 0;
let nbLoaded = 0;

function nbEscape(s) {
  return s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

/** 把一条 uBO 风格规则编译成正则；返回 null 表示不支持 */
function nbCompile(line) {
  let s = String(line || '').trim();
  if (!s || s[0] === '!' || s[0] === '[') return null;
  if (s.indexOf('##') >= 0 || s.indexOf('#@#') >= 0) return null;  // 元素规则不走这里

  let allow = false;
  if (s.startsWith('@@')) { allow = true; s = s.slice(2); }
  // 去掉 $ 后面的选项。带 domain= / third-party 限定的规则直接跳过（不支持，跳过比误伤安全）
  const dq = s.indexOf('$');
  if (dq >= 0) {
    const opts = s.slice(dq + 1);
    if (/domain=|third-party/.test(opts)) return null;
    s = s.slice(0, dq);
  }

  let body;
  if (s.startsWith('||')) {
    // 域名锚点
    let rest = s.slice(2);
    const sep = rest.indexOf('^');
    if (sep >= 0) rest = rest.slice(0, sep);
    body = '^https?://([^/]*\\.)?' + nbEscape(rest).replace(/\\\*/g, '.*') + '([/:?#]|$)';
  } else if (s.startsWith('|')) {
    body = '^' + nbEscape(s.slice(1)).replace(/\\\*/g, '.*');
  } else if (s.indexOf('*') >= 0) {
    body = nbEscape(s).replace(/\\\*/g, '.*');
  } else {
    // 纯子串
    body = nbEscape(s);
  }

  try {
    return { re: new RegExp(body, 'i'), allow: allow, raw: line };
  } catch (e) {
    return null;
  }
}

async function nbLoad() {
  try {
    const r = await fetch(NB_API + '?t=' + Date.now());
    if (!r.ok) throw new Error('http ' + r.status);
    const txt = await r.text();
    const lines = txt.split('\n');
    const out = [];
    for (const ln of lines) {
      const c = nbCompile(ln);
      if (c) out.push(c);
    }
    nbRules = out;
    nbRaw = lines.filter(x => x.trim() && x.trim()[0] !== '!');
    nbLoaded = Date.now();
    console.log('[minis] netblock loaded:', nbRules.length, 'rules');
    setBadge(false);
  } catch (e) {
    // 服务没起：保持上一次的规则（宁可不更新，也别清空）
    console.warn('[minis] netblock load failed:', e && e.message);
  }
}

/* 判断某 URL 是否该拦 */
function nbShouldBlock(url) {
  if (!nbRules.length) return false;
  let allow = false;
  for (let i = 0; i < nbRules.length; i++) {
    const r = nbRules[i];
    if (r.re.test(url)) {
      if (r.allow) return false;   // 白名单优先，立即放行
      allow = true;
    }
  }
  return allow;
}

try {
  browser.webRequest.onBeforeRequest.addListener(
    details => {
      if (details.tabId < 0) return {};             // 后台请求不管
      // 绝不拦本地服务自己的请求
      if (/^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(details.url)) return {};
      if (nbShouldBlock(details.url)) {
        nbHits++;
        try {
          browser.browserAction.setBadgeText({ text: String(nbHits > 999 ? '999' : nbHits) });
          browser.browserAction.setBadgeBackgroundColor({ color: '#c33' });
        } catch (e) {}
        return { cancel: true };
      }
      return {};
    },
    { urls: ['<all_urls>'], types: ['script', 'image', 'xmlhttprequest',
                                   'sub_frame', 'stylesheet', 'media', 'font', 'other'] },
    ['blocking']
  );
  console.log('[minis] webRequest blocking installed');
} catch (e) {
  console.warn('[minis] webRequest unavailable:', e && e.message);
}

/* 启动即拉一次，之后每 30 分钟刷新（规则改动很快生效） */
nbLoad();
setInterval(nbLoad, 30 * 60 * 1000);

/* 平台 RPC：让 Minis 侧能查状态 / 强制刷新 */
browser.runtime.onMessage.addListener((m, s) => {
  if (!m || m.cmd !== 'netblock') return;
  if (m.action === 'reload') { nbLoad(); return Promise.resolve({ ok: true }); }
  return Promise.resolve({
    ok: true, rules: nbRules.length, hits: nbHits,
    loadedAt: nbLoaded, raw: nbRaw.slice(0, 20)
  });
});
