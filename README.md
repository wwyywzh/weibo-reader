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
│   └── 0002_groups_and_stars.sql  # 分组与星标收藏迁移
├── public/
│   ├── _headers             # 静态资源缓存响应头
│   ├── icons/               # PWA 图标（180 / 192 / 512 / maskable）
│   ├── manifest.webmanifest # PWA 清单
│   └── sw.js                # Service Worker
├── src/
│   ├── client/              # 前端三栏 UI、组件、样式与 API 封装
│   ├── shared/types.ts      # 前后端共享类型定义
│   └── worker/              # Hono API、鉴权、D1 查询与微博抓取同步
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
2. **执行远端数据库迁移**：将 `migrations/0001_init.sql` 与 `migrations/0002_groups_and_stars.sql` 应用到你的 D1 数据库。
3. **配置 Secret**：在 Cloudflare Worker 中设置 `SESSION_SECRET`（用于签发登录会话）。
4. **部署**：运行 `npm run deploy`，并根据需要绑定自定义域名。

> 默认 Cron 调度为 `*/15 * * * *`，可在 `cloudflare.config.ts` 的 `triggers` 中按需调整。

## 主要 API 接口

除 `/api/health` 与 `/api/auth/*` 外，其余 `/api/*` 接口均需要登录会话：

| 分类 | 接口 |
| --- | --- |
| 健康检查与认证 | `GET /api/health`、`GET /api/auth/status`、`POST /api/auth/setup`、`POST /api/auth/login`、`POST /api/auth/logout` |
| 分组管理 | `GET /api/groups`、`POST /api/groups`、`PATCH /api/groups/:id`、`DELETE /api/groups/:id` |
| 订阅与同步 | `GET /api/subscriptions`、`POST /api/subscriptions`、`PATCH /api/subscriptions/:uid`、`DELETE /api/subscriptions/:uid`、`POST /api/subscriptions/:uid/refresh`、`POST /api/subscriptions/:uid/mark-all-read`、`POST /api/sync` |
| 微博与收藏 | `GET /api/posts`、`GET /api/posts/:id`、`PATCH /api/posts/:id/read`、`PATCH /api/posts/:id/star`、`POST /api/posts/mark-all-read` |
| 设置与媒体 | `GET /api/settings`、`PUT /api/settings`、`GET /api/media/proxy` |

## 常用快捷键

- `s`：收藏 / 取消收藏当前阅读的微博
- 其余阅读器快捷键可在桌面端界面底部的快捷键提示栏查看

## 说明

本仓库不包含 `node_modules/`、本地数据库状态（`.cloudflare/`）及任何密钥或个人数据。项目仅用于个人学习与自托管阅读，请遵守相关平台的服务条款与访问频率限制。
