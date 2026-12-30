# 微阅 · 微博 RSS 阅读器

一个面向个人单用户使用的网页版新浪微博 RSS 阅读器，采用经典三栏布局，基于 Cloudflare Workers + Static Assets + D1 构建，支持多端数据同步、定时抓取、分组管理、星标收藏、移动端优化与 PWA 安装。

## 功能特性

- **三栏阅读器布局**：左侧订阅与分组导航，中间聚合时间线 / 单博主列表，右侧正文阅读器（支持图片灯箱与视频/转发展示）。
- **服务端持久化与定时同步**：订阅列表、分组、已读状态与收藏保存在 Cloudflare D1，换设备打开一致；内置 Cron Trigger（默认 `*/15 * * * *`，每 15 分钟）自动抓取已订阅博主的最新微博。
- **单用户访问口令**：首次打开初始化访问口令，支持多浏览器会话解锁，后端通过 `SESSION_SECRET` 签名会话。
- **分组管理**：创建、重命名、删除分组，支持在添加订阅时指定分组或在订阅管理中批量调整；侧边栏分组支持折叠（状态保存在本地 `localStorage`），并提供「未分组」视图。
- **星标收藏**：支持在列表行内或阅读器中一键收藏 / 取消收藏（快捷键 `s`），侧边栏提供独立的「星标收藏」视图与计数。
- **手机端优化**：适配安全区域（`viewport-fit=cover`）、移动端底部导航栏（全部 / 未读 / 收藏 / 订阅）、阅读器底部操作栏、返回键历史栈适配以及图片灯箱左右滑动切换。
- **PWA 支持**：提供 Web App Manifest、Service Worker（核心静态资源预缓存，API 请求直连网络）及多尺寸图标，支持安装到手机或桌面主屏幕。
- **媒体代理**：内置 `/api/media/proxy` 代理微博图片并启用边缘缓存。
- **全文搜索与条件筛选**：支持空格分隔多关键词 AND 搜索（覆盖正文、转发内容与博主昵称），支持「仅原创」「含图/视频」与时间范围（24 小时 / 7 天 / 30 天）组合筛选。
- **数据自动清理策略**：可在设置中配置历史微博保留天数（默认永久保留，支持 7–3650 天），仅清理已读且未收藏的旧微博，支持定时任务自动执行与手动一键清理。
- **抓取健康监控与 Cookie 测试**：支持在保存前测试 Cookie 有效性，并在设置中查看每个订阅源的健康状态、最近抓取时间、连续错误次数与一键重试。
- **多媒体体验补全**：支持按需展开长文全文、Live Photo 灯箱内联动态播放切换、视频内联播放与失败回退外链，以及转发原博删除/不可见的友好提示。
- **导入导出**：支持订阅与分组配置的 JSON 导出/导入（自动合并新建分组与未分组订阅），支持星标收藏导出为 Markdown 或 JSON。
- **私有 RSS / Atom 输出**：支持生成/轮换/关闭独立私有 Token，输出标准 RSS 2.0 与 Atom 1.0 订阅源（支持按分组、单博主、仅收藏、仅原创筛选），供第三方 RSS 客户端订阅。

## 技术栈

- **前端**：React / Preact（`preact/compat`）、Vite、`lucide-react`、原生 CSS（Design Tokens）
- **后端**：Cloudflare Workers、Hono、Cloudflare D1（SQLite）
- **配置与构建**：TypeScript、`cf` CLI、`@cloudflare/vite-plugin`

## 目录结构

```text
weibo-reader/
├── cloudflare.config.ts     # Cloudflare Worker / D1 / Cron 配置
├── index.html               # HTML 入口（含 PWA meta 与主题初始化）
├── migrations/
│   ├── 0001_init.sql        # 初始表结构（订阅、微博、设置等）
│   ├── 0002_groups_and_stars.sql  # 分组与星标收藏迁移
│   └── 0003_phase3.sql      # 筛选与自动清理复合索引迁移
├── public/
│   ├── _headers             # 静态资源缓存响应头
│   ├── icons/               # PWA 图标（180 / 192 / 512 / maskable）
│   ├── manifest.webmanifest # PWA 清单
│   └── sw.js                # Service Worker
├── src/
│   ├── client/              # 前端三栏 UI、组件、样式与 API 封装
│   ├── shared/types.ts      # 前后端共享类型定义
│   └── worker/              # Hono API、鉴权、D1 查询、RSS/Atom 生成与微博抓取同步
├── package.json
├── tsconfig*.json
└── vite.config.ts
```

## 本地开发

```bash
git clone https://github.com/wwyywzh/weibo-reader.git
cd weibo-reader
npm install
npm run db:migrate:local
npm run dev
```

常用命令：

```bash
npm run typecheck         # TypeScript 类型检查
npm run build             # 构建生产产物
npm run db:migrate:local  # 应用本地 D1 数据库迁移
npm run deploy            # 部署到 Cloudflare Workers
```

## 部署到 Cloudflare

如果部署到你自己的 Cloudflare 账号，请按以下顺序操作：

1. **创建 D1 数据库**，并将生成的 `id` 和 `name` 填入 `cloudflare.config.ts` 中的 `env.DB` 以及 `package.json` 的 `db:migrate:local` 命令。
2. **执行远端数据库迁移**：依次将 `migrations/0001_init.sql`、`migrations/0002_groups_and_stars.sql` 与 `migrations/0003_phase3.sql` 应用到你的 D1 数据库。
3. **配置 Secret**：在 Cloudflare Worker 中设置 `SESSION_SECRET`（用于签发登录会话）。
4. **部署**：运行 `npm run deploy`，并根据需要绑定自定义域名。

> 默认 Cron 调度为 `*/15 * * * *`，可在 `cloudflare.config.ts` 的 `triggers` 中按需调整。

## 主要 API 接口

除 `/api/health`、`/api/auth/*` 与带私有 Token 的 `/api/feed/:token/*` 外，其余 `/api/*` 接口均需要登录会话：

| 分类 | 接口 |
| --- | --- |
| 健康检查与认证 | `GET /api/health`、`GET /api/auth/status`、`POST /api/auth/setup`、`POST /api/auth/login`、`POST /api/auth/logout` |
| 分组管理 | `GET /api/groups`、`POST /api/groups`、`PATCH /api/groups/:id`、`DELETE /api/groups/:id` |
| 订阅与同步 | `GET /api/subscriptions`、`POST /api/subscriptions`、`PATCH /api/subscriptions/:uid`、`DELETE /api/subscriptions/:uid`、`POST /api/subscriptions/:uid/refresh`、`POST /api/subscriptions/:uid/mark-all-read`、`POST /api/sync` |
| 微博与收藏 | `GET /api/posts`（支持 `q`、`originalOnly`、`mediaOnly`、`days`）、`GET /api/posts/:id`、`POST /api/posts/:id/expand`、`PATCH /api/posts/:id/read`、`PATCH /api/posts/:id/star`、`POST /api/posts/mark-all-read` |
| 设置、维护与媒体 | `GET /api/settings`、`PUT /api/settings`、`POST /api/settings/test-cookie`、`POST/DELETE /api/settings/rss-token`、`POST /api/maintenance/cleanup`、`GET /api/media/proxy` |
| 导入导出与订阅源 | `GET /api/export/subscriptions`、`POST /api/import/subscriptions`、`GET /api/export/starred`、`GET /api/feed/:token/rss.xml`、`GET /api/feed/:token/atom.xml` |

## 自托管部署（Miniflare 生产模式，无需 Cloudflare 账号）

适用于内网 Linux 服务器（如 Ubuntu 24.04 x86_64，Node.js 22+）常驻运行：

1. 本地构建：`npm ci && npm run build`（产物生成在 `.cloudflare/output/v1/workers/default/`）。
2. 将源码（含 `migrations/`、`scripts/`、`node_modules/` 和构建产物）同步到目标目录（如 `/opt/weibo`）。生产运行依赖 `miniflare` 与 `cf`，已列入 `dependencies`。
3. 用 systemd 托管启动脚本 `scripts/serve-prod.cjs`：

```ini
[Unit]
Description=Weibo Reader (weibo-reader)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=zhang
WorkingDirectory=/opt/weibo
Environment=HOST=0.0.0.0
Environment=PORT=1200
Environment=WEIBO_STATE_DIR=/opt/weibo/data
Environment=CRON_INTERVAL_MS=900000
EnvironmentFile=/etc/weibo.env
ExecStart=/usr/bin/node /opt/weibo/scripts/serve-prod.cjs
Restart=always
RestartSec=3
LimitNOFILE=65536
SuccessExitStatus=143
MemoryMax=500M

[Install]
WantedBy=multi-user.target
```

- `/etc/weibo.env`（权限 `0600`）里写 `SESSION_SECRET=<随机64位十六进制>`（可选再写 `ACCESS_PASSWORD=<口令>` 固定登录口令；不写在网页首次打开时自行初始化）。
- 启动脚本会先调用 `cf d1 migrations apply` 在 `WEIBO_STATE_DIR` 完成本地 D1 迁移，再启动 Miniflare 并通过内部定时器驱动原生 `scheduled` 同步任务（默认每 15 分钟一轮）。
- 可选环境变量：`CRON_INTERVAL_MS`（默认 900000）、`CRON_STARTUP_DELAY_MS`（首次定时延迟，默认 15000）。

## RSSHub 兼容接口（无缝替代 RSSHub 微博源）

- `GET /weibo/user/:uid`（也兼容末尾斜杠，支持 `?originalOnly=1`）：输出与 RSSHub 一致的 RSS 2.0 格式，`<guid>` 和 `<link>` 均为 `https://weibo.com/<uid>/<bid>`，客户端按 GUID 去重可保留已读状态。
- 该路径免登录免 token：若该 UID 尚未订阅会自动加入订阅并立即抓取；10 分钟内走本地缓存，抓取失败有 5 分钟冷却并回退返回缓存内容。
- `GET /healthz`：健康检查，返回 `ok`。
- 设置面板的「单博主 RSS」直接生成上述格式链接；分组/星标/全部时间线聚合源仍使用带私有令牌的 `/api/feed/<token>/rss.xml`。

> 安全提示：`/weibo/user/:uid` 不带鉴权且会自动写订阅，仅限内网/Tailscale 访问，请勿在公网路由器上映射该端口。

## 常用快捷键

- `s`：收藏 / 取消收藏当前阅读的微博
- 其余阅读器快捷键可在桌面端界面底部的快捷键提示栏查看

## 说明

本仓库不包含 `node_modules/`、本地数据库状态（`.cloudflare/`）及任何密钥或个人数据。项目仅用于个人学习与自托管阅读，请遵守相关平台的服务条款与访问频率限制。
