# Element Blocker · 元素屏蔽器

点一下就把网页元素永久藏掉 —— 并且**让 AI 能直接管规则**。

为「AI 可编程的页面净化」而做：规则不是锁在某个插件的黑盒里，而是一份纯 JSON，
人和 AI（通过 MCP）都能增删改查。

## 为什么做这个

现有的广告拦截器（uBlock Origin / AdGuard / ABP）都很强，但有同一个硬伤：

- **订阅列表只读** —— 误伤了某个元素，你删不掉那一条，只能写例外规则抵消
- **规则藏在插件私有存储里** —— 外部程序（包括 AI）没法读写
- **手机上找选择器极其痛苦**

这个项目只解决三件事：**点得准、删得掉、AI 管得了**。

## 组成

| 文件 | 作用 |
|---|---|
| `minis-eb.user.js` | 页面里的点选器。悬浮 🚫 按钮 → 高亮元素 → 上/下一层微调 → 一键屏蔽 |
| `ebd.py` | 本地服务（8892）。存规则、给点选器提供 HTTP 接口、导出 uBO 格式 |
| `eb-mcp.py` | MCP 服务器（stdio）。让 AI 直接增删改查规则 |
| `ebd-ensure.sh` | 自愈脚本，服务挂了自动拉起 |

## 快速开始

```sh
# 1. 起服务
cd element-blocker && sh ebd-ensure.sh ensure

# 2. 装点选器
#    Chrome/Edge: Tampermonkey → 添加新脚本 → 粘贴 minis-eb.user.js
#    Firefox:     Violentmonkey 同上
#    或者直接访问 http://127.0.0.1:8892/eb.user.js 触发安装

# 3. 用
#    任意网页右下角出现 🚫 → 点它 → 点要屏蔽的元素 → 屏蔽
```

打开 `http://127.0.0.1:8892/panel` 可以在手机上直接管理规则。

## 接 MCP（让 AI 管规则）

```sh
minis-mcp-cli add --name element-blocker \
  --command python3 \
  --args "/var/minis/shared/element-blocker/eb-mcp.py"
```

暴露 6 个工具：

| 工具 | 作用 |
|---|---|
| `eb_list` | 列规则，可按域名过滤，`compact=true` 输出 uBO 格式 |
| `eb_add` | 加一条 `{host, sel, note}` |
| `eb_remove` | 按 id 删 |
| `eb_clear` | 清空某站点 |
| `eb_export` | 导出 uBO / AdGuard 通用格式 |
| `eb_hosts` | 列出有规则的域名及条数 |

对话示例：

> 「把 bilibili 那个一直飘的推荐条藏掉」
> → AI 调 `eb_add {host:"m.bilibili.com", sel:".recommend-wrap"}`

## HTTP 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | `{ok, rules:n}` |
| GET | `/rules?host=x.com` | 列规则（父域自动含子域） |
| GET | `/ubo?host=x.com` | 导出 uBO 格式纯文本 |
| GET | `/panel?host=x.com` | 手机可开的规则管理页 |
| GET | `/eb.user.js` | 下发点选器本体 |
| POST | `/add` `/pick` | `{host, sel, note}` 加规则 |
| POST | `/rm` `/clear` | 删一条 / 清空一站 |

全部带 `Access-Control-Allow-Origin: *`，所以任意 HTTPS 页面都能直接 `fetch`——
`http://127.0.0.1` 属于 potentially-trustworthy origin，不受混合内容拦截。

## 规则格式

```json
{"rules": [
  {"id": "a1b2c3d4e5", "host": "m.bilibili.com",
   "sel": "#app > div.m-video > div.m-navbar",
   "note": "顶部栏", "src": "pick", "t": 1796291921}
]}
```

域名匹配：`a.com` 自动包含 `x.a.com`；`*.a.com` 只匹配子域。精确域名优先。

## 跟 uBlock 的关系

不冲突，可以并存。本项目的规则能一键导出成 uBO 语法：

```
m.bilibili.com##.推荐条
```

粘进 uBO「我的过滤器」即可——**这样规则就变成全局的，不再依赖本项目的脚本运行**。
平时用点选器快速试，确认无误后导出，这是最省事的组合。


## 网络层拦截（配合浏览器扩展）

只做元素隐藏是「治标」。真正的广告请求拦截需要 `webRequest` 阻塞权限——
**油猴拿不到，浏览器扩展才有**。

所以本项目还提供一个 MV2 扩展侧模块 `netblock.js`：

- 从 `/netblock` 拉 uBO 子集语法规则
- 用 `webRequest.onBeforeRequest` 在请求发出前掐掉
- **白名单优先**：命中 `@@` 立刻放行，绝不误伤
- 规则改完调 `netblock reload` 即刻生效，**不用重装扩展**

支持语法：`||domain^`、`||domain/path/*`、`/substring`、`@@` 白名单。
带 `domain=` / `third-party` 限定的规则直接跳过——**跳过比误伤安全**。

### 接口

| 路径 | 说明 |
|---|---|
| `GET /netblock` | 下发规则文本（扩展拉这个） |
| `GET /netblock.json` | 规则列表（带 id/note） |
| `POST /net/add` | `{line, note}` 加一条 |
| `POST /net/rm` | `{line}` 或 `{id}` 删一条 |

预置 50+ 条常用规则：`python3 seed-net.py`

### 热更新

```
改规则 → POST /net/add → 扩展 30 分钟内自动拉   （或打开 popup 立即重拉）
```

**代码一次装好，规则永远热改**，这是整个设计的前提。

## 已知限制

- 油猴版只做元素隐藏；网络层拦截需要配套扩展（见上节）
- 规则存在本机 `~/.element-blocker/rules.json`（本项目默认 `/var/minis/shared/element-blocker/`）
- 选择器生成上限 6 层，遇到极端嵌套（如 Shadow DOM）可能不理想

## License

MIT
