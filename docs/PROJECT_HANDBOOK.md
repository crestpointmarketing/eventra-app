# Eventra 项目交接手册（给接手的 AI / 开发者）

> 基线：`main` @ PR #31（2026-11-09）。整理日期：2026-11-09。
> 读完本文即可开始开发。本文描述的是**代码当前真实状态**；与旧审计文档冲突时以本文和代码为准。
> 所有路径相对仓库根目录；`src/...` 下的 `@/` 别名指向 `src/`。

---

## 0. 先读这 12 条（最容易踩的坑）

1. **Next.js 是 16.4（App Router），不是你记忆中的版本。** 动用任何 Next API 前先读 `node_modules/next/dist/docs/`（`AGENTS.md` 的要求）。中间件文件叫 `src/proxy.ts`，导出函数名是 `proxy`，**没有** `middleware.ts`。
2. **只能连 Eventra 自己的 Supabase 项目** `tbicyyhprqbhimhrihgn`。`src/lib/supabase/project.ts` 的 `eventraDatabaseUrl()` 对任何其他 URL 直接抛错（防止连到兄弟项目 Pomelo）。不要绕过它。
3. **本地开发连的就是生产数据库**（`.env.local` 指向生产项目，没有独立的 staging 库）。本地点按钮 = 改线上数据。测试请用隔离的测试记录并清理。
4. **合并到 `main` 会自动部署生产**（Vercel → https://eventra.crestpointmarketing.net），但**数据库迁移不会自动应用**。新迁移必须先 `npx supabase db push --linked`（需要用户明确同意），再合并依赖它的代码。
5. **权限在数据库里，不在前端。** public schema 的所有表都开了 RLS；访问前提是用户在 `eventra_members` 表里。注册 ≠ 有权限。前端隐藏按钮只是体验，真正拦截靠 RLS 和触发器。
6. **新建 events / leads / assets 时 owner 字段必须等于当前用户**（触发器 `protect_eventra_ownership` 强制）。用 `insertOwnedEvent`（`src/lib/events/write.ts`）和 `insertAssignedTask`（`src/lib/tasks/write.ts`），不要直接 `insert`。
7. **任务没有 `module` / `reminder_at` 列**，它们以 HTML 注释编码在 `tasks.description` 开头（`<!-- eventra:module=x -->`）。读写任务用 `src/lib/api/tasks.ts` 的导出函数（`fetchTasks`、`fetchEventTasks`、`fetchTask`、`createTask`、`updateTask`），它们内部调用未导出的 `normalizeTask` / `prepareTaskWrite`；必须直接写库时用 `lib/tasks/modules.ts` 的 `encodeTaskModule` / `encodeTaskReminder`（参照 `tasks/new/page.tsx`）。`tasks.event_id` 必填。
8. **日期列是 `YYYY-MM-DD` 字符串。** 不要 `new Date('2026-10-01')`（按 UTC 解析，美国时区会差一天）。用 `src/lib/date-only.ts`：`formatDateOnly`、`dateOnlyToLocalDate`、`localDateKey`。
9. **shadcn `Select` 会丢弃 `''` 值**（`src/components/ui/select.tsx`，为了修 Radix 重置 bug）。选项值不要用空字符串，用 `'all'` 之类的哨兵值。
10. **搜索结果不得编造任何事实。** 未知就是 Unknown，不是 No 也不是 0；没有官方原文引用就不能标 Verified。见第 9 节。
11. **全量列表用 `fetchAllRows`**（`src/lib/api/pagination.ts`），Supabase 单次最多返回 1000 行。
12. **写完任何影响事件/任务的数据后调用 `refreshEventData(queryClient)`**（`src/lib/query-refresh.ts`），否则 EventPulse、Dashboard、任务列表会显示旧数据。

---

## 1. 产品是什么

Eventra（产品内模块名 **EventPulse**）是 B2B 营销团队的**活动营销管理 SaaS**：找到值得参加/赞助/参展的行业活动 → 核验 → 纳入活动组合 → 拆任务执行 → 收集线索 → AI 辅助跟进邮件。

核心闭环：

```
Discover（AI 搜索 + 官网证据核验）
  → Review 队列 / 直接导入（人工确认，绝不自动入库）
  → My Events（活动组合 Portfolio）→ 活动详情（AI 分析、风险、评论、文件、分享）
  → Tasks（28 个起步任务模板、8 个业务模块、清单、协作者、成本）
  → Leads（导入、AI 摘要/评分、备注、活动记录）
  → Email（模板库 + AI 草稿，手动发送后标记）
  → Reports（统计）
```

- 用户：一个市场团队（单团队、单工作区；没有多租户）。
- 设计原则（来自产品方）："Find broadly, verify narrowly, explain every result, and import only with user approval."

### 1.1 页面与路由（共 30 个）

工作区页面都在 `src/app/(dashboard)/`，需要登录 + 团队成员身份。左侧栏定义在 `src/components/layout/app-shell.tsx`：`MAIN_NAV`（主菜单）和 `FOOTER_NAV`（Settings、Help & Support）；顶栏标题来自 `PAGE_TITLES`（**按顺序首个匹配生效**，具体路径要排在前缀之前，如 `/events/new` 在 `/events` 前）。

| 侧栏菜单 | 路由 | 主要文件 | 说明 |
|---|---|---|---|
| Discover | `/discover?view=discover` | `components/events/find-events-view.tsx` | AI 活动搜索；两种模式：Discover events / Find a specific event |
| （My Events 的 Portfolio 标签） | `/discover?view=portfolio`（`/discover` 的默认视图） | `app/(dashboard)/discover/page.tsx` | 活动组合表格、筛选、批量操作、导出；`?view=insights` 为洞察页 |
| Eventra Library | `/library`、`/library/[id]`（旧地址 `/atlas` 永久跳转） | `app/(dashboard)/library/*`、`components/atlas/*` | 展会库：每届展会的全部信息、上传资料解析、官网抓取、公司参与与费用（见 8.4） |
| Trips | `/trips`、`/trips/new`、`/trips/[id]`、`/settings/travel` | `app/(dashboard)/trips/*`、`components/trips/*` | 出差申请：员工规划门票/机票/酒店/其他费用 → 主管审批 → 付款负责人办理（见 8.5） |
| My Events | `/my-events`、`/my-events/[id]` | `app/(dashboard)/my-events/*`、`components/my-events/*`、`lib/my-events/history.ts` | 公司与每个展会的历年档案：是否参加、费用、谁参加、住宿、复盘（见 8.6）。**侧栏 My Events 打开的就是这里**；页内标签可切到 Portfolio，Portfolio 标签栏的「History by event」可切回 |
| Review | `/discover?view=review` | `components/events/review-queue-view.tsx` | 搜索结果审核队列（批准/拒绝） |
| Overview | `/dashboard` | `app/(dashboard)/dashboard/page.tsx` | 周/月/年日历（.ics 导出）、统计卡 |
| Leads | `/leads`、`/leads/[id]` | `app/(dashboard)/leads/...` | 线索列表、详情、AI、邮件 |
| Tasks | `/tasks`、`/tasks/new`、`/tasks/[id]` | `app/(dashboard)/tasks/...` | 任务列表（按 8 模块分组）、详情 |
| Email Templates | `/email-templates` | `components/email-templates/*` | 模板库 |
| Assets | `/assets` | `app/(dashboard)/assets/page.tsx` | 文件库 |
| Reports | `/analytics` | `app/(dashboard)/analytics/page.tsx` | 客户端计算的统计图表 |
| Settings | `/settings`、`/settings/{account,notifications,security,company-intelligence}` | `app/(dashboard)/settings/*` | 账户、提醒、安全、公司信息（AI 上下文） |
| Help | `/help`（公开） | `app/help/page.tsx` | 帮助指南 |

其他：`/events/new`、`/events/[id]`（`layout.tsx` 承载头部操作：编辑/复制/导出 JSON 和 PDF/删除/分享）、`/events/[id]/{edit,assets,leads}`、`/events`（重定向到 `/discover`）。

公开页面：`/`（营销首页）、`/about`、`/help`、`/contact`（只生成文本供复制，不发送）、`/login`、`/reset-password`、`/auth/callback`、`/share/[token]`（30 天有效的只读活动分享页）。公开页使用旧的顶部导航 `components/layout/top-nav.tsx`。

---

## 2. 环境、运行与发布

### 2.1 外部资源

| 资源 | 地址 / 标识 |
|---|---|
| GitHub | https://github.com/crestpointmarketing/eventra-app（`main` 为生产分支；仓库**未开启自动合并**） |
| 生产域名 | https://eventra.crestpointmarketing.net |
| Vercel 项目 | https://vercel.com/crestpointmarketings-projects/eventra-app（projectId `prj_kc8talqMja10DCFH4EkUVXhg5m7E`）；PR 会生成需要 Vercel 登录才能访问的预览地址 |
| Supabase | 项目 ref `tbicyyhprqbhimhrihgn`（名称 eventra-production），本地 CLI 已 link |
| Cron | `vercel.json`：每分钟 `/api/cron/event-search`（续跑搜索任务）；每小时第 17 分 `/api/cron/atlas-crawl`（展会库官网抓取） |

### 2.2 环境变量（`.env.example`）

| 变量 | 作用 | 可见性 |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | 必须是 `https://tbicyyhprqbhimhrihgn.supabase.co` | 浏览器 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase 公钥（受 RLS 约束） | 浏览器 |
| `OPENAI_API_KEY` | 所有 GPT 功能，含 Discover 联网找活动 | 仅服务端 |
| `EVENT_SEARCH_MODEL` | 可选：Discover 联网找活动用的模型，默认 `gpt-5.5`（便宜一档可设 `gpt-5.4-mini`，找到的少约 4 成） | 仅服务端 |
| `PERPLEXITY_API_KEY` | 活动分析（`event-intelligence-service.ts`）；Discover 的第二个搜索引擎（没配就只用 OpenAI） | 仅服务端 |
| `SUPABASE_SERVICE_ROLE_KEY` | 仅搜索 worker 使用（绕过 RLS） | 仅服务端，绝不能加 `NEXT_PUBLIC_` |
| `CRON_SECRET` | cron 路由的 Bearer 校验 | 仅服务端 |

### 2.3 本地命令

- Node `>=22.15 <23`。`npm ci` → 复制 `.env.example` 为 `.env.local` 并填值 → `npm run dev`。
- 开发服务器默认端口 3000。
- `npm run check` = lint + `tsc --noEmit` + 单元测试 + `next build`。**提交前必须跑通**；CI（`.github/workflows/check.yml`）跑同样的命令，外加 `npm audit --omit=dev --audit-level=high`（新公布的依赖漏洞会让 CI 失败，与改动无关时用 `npm audit fix` 单独开 PR 修）。
- CI 使用占位 Supabase 地址，所以**模块顶层不能调用 `createClient()` / `new OpenAI()`**，必须懒加载，否则 build 失败。

### 2.4 发布流程（务必按顺序）

1. 新分支 → 改动 → `npm run check` → PR（squash 合并是惯例，PR 标题即 commit 标题）。
2. 如有新迁移：先 `npx supabase db push --linked --dry-run` 看清单，**征得用户同意后** `npx supabase db push --linked`。
3. CI 通过后合并 → Vercel 自动部署生产（约 1–2 分钟）。
4. 部署状态：`gh api repos/crestpointmarketing/eventra-app/commits/<sha>/status`。

Supabase CLI 新版注意：`db query` 用 `--remote`（`--linked` 已弃用），只读查询必须加 `--read-only`，写操作在 agent 模式下会要求确认。

### 2.5 管理团队成员与管理员

在应用里做：**Settings → Members**（`app/(dashboard)/settings/members/page.tsx`，迁移 `20261211020000_member_management.sql`）。管理员可以加人、改角色、移除、设主管和付款负责人；普通成员只读。

- 加人 = 给**已注册并已确认邮箱**的账号开通访问（`add_org_member(email, role, supervisor)`）。系统不发邀请邮件：对方先在登录页注册，管理员再输入同一个邮箱。加人时必须选主管（或明确选「没有」），否则对方无法提交出差。
- 改角色 `set_org_member_role`：每家公司至少保留一个管理员。移除 `remove_org_member`：不能移除自己；只收回访问，账号和他创建的数据都保留，他担任的付款人和主管关系被清空。
- 三个函数都只对本公司管理员开放、只动本公司成员；`eventra_members` 仍然不能从前端直接写。
- 直接用 SQL 加人时注意 `eventra_members.organization_id` 必填（旧的 `insert into eventra_members(user_id)` 写法会失败）。

当前成员与角色以数据库为准。仓库是公开的，不要在任何提交里写入账号、密码或密钥。

---

## 3. 技术栈

| 层 | 选型（版本以 lockfile 为准） |
|---|---|
| 框架 | Next.js 16.4.3（App Router、Turbopack）、React 19.2、TypeScript 5（strict） |
| 数据 | Supabase（Postgres + Auth + Storage），`@supabase/ssr` + `supabase-js` 2 |
| 客户端状态 | TanStack Query 5（`providers/query-provider.tsx`：staleTime 60s，关闭窗口聚焦重取，换用户时清缓存）；`zustand` 已安装但**未使用** |
| UI | Tailwind CSS 3.4、shadcn/ui（new-york）、Radix、lucide-react 0.563、sonner（toast）、framer-motion、recharts、next-themes（`class` 暗色模式） |
| 表单校验 | react-hook-form + zod 4 |
| AI | OpenAI SDK 6（`gpt-4o-mini` 为主）、Perplexity（`sonar-pro` / `sonar`，经 OpenAI SDK 的 baseURL） |
| 文件 | papaparse（CSV 导入）、exceljs（XLSX 导出）、jspdf + autotable（PDF） |
| 测试 | Node 内置 test runner + tsx；PGlite（内存 Postgres）跑真实迁移 |
| 部署 | Vercel + Vercel Cron；GitHub Actions；Dependabot |

刻意推迟的大版本升级：Tailwind 4、TypeScript 6、ESLint 10、lucide-react 1、openai 7、framer-motion 14（Dependabot PR #1/#3/#4/#5/#21 仍开着，需要单独评估迁移）。

---

## 4. 目录结构

```
src/
  proxy.ts                     Next 16 中间件：刷新会话、公开路径、/api 401
  app/
    layout.tsx                 根布局（force-dynamic、ThemeProvider、QueryProvider、Toaster）
    page.tsx, about/, help/, contact/, login/, reset-password/, auth/callback/, share/[token]/
    (dashboard)/layout.tsx     登录 + is_eventra_member 闸门 → AppShell
    (dashboard)/<页面>/         见 1.1
    api/
      ai/<13 个路由>/           AI 功能（guardAI 保护）
      discover-events/{,parse,cancel,retry,import}/   活动搜索
      cron/event-search/       Vercel Cron 续跑 worker
      events/bulk-delete/, events/[id]/share/
      company-intelligence/    GET/PUT 公司信息
  components/
    layout/app-shell.tsx       工作区侧栏 + 顶栏（铃铛=我逾期/今天到期任务）
    layout/top-nav.tsx         公开页顶部导航
    marketing/product-demo.tsx 首页产品演示（页面绘制，非视频文件）
    events/                    Discover / Portfolio / Review / 活动详情各部件（见 8.1）
    leads/, email/, email-templates/, tasks/, company-intelligence/, dashboard/, settings/, auth/, ai/
    users/user-select.tsx      负责人选择器（读 users 表）
    ui/                        shadcn 组件
  hooks/                       TanStack Query 封装（useTasks、useEvents、useLeads、useIsAdmin…）
  lib/
    supabase/{client,server,middleware,project,auth}.ts
    api/*.ts                   各表的数据访问（浏览器端；含 saved-search.ts 收藏）
    api/guard.ts               AI/搜索路由的统一守卫
    ai/*.ts                    OpenAI/Perplexity 服务、提示、schema、公司上下文
    events/*.ts                搜索流水线、导入写入、默认任务、ics、优先级、分类
    tasks/{modules,write}.ts   8 个任务模块与描述编码、带负责人的任务写入
    security/public-fetch.ts   防 SSRF 的抓取
    date-only.ts, export.ts, safe-preview.ts, query-refresh.ts, analytics.ts
  providers/                   query-provider、theme-provider
  types/                       database.ts（手写类型）、email-templates.ts、company-intelligence.ts
supabase/migrations/           唯一可信的数据库变更来源（9 个文件）
supabase/*.sql                 遗留脚本，从未作为迁移应用，忽略
tests/                         *.test.ts 单元/数据库测试；*.mjs 手动线上冒烟脚本
docs/                          审计与设计文档（见第 14 节）
```

最大的几个文件（改动热点）：`app/(dashboard)/discover/page.tsx`（~1050 行）、`tasks/[id]/page.tsx`、`components/events/search-filters.tsx`、`find-events-view.tsx`、`review-queue-view.tsx`、`leads/page.tsx`、`tasks/page.tsx`、`email/email-composer.tsx`。

---

## 5. 架构与请求流

```
浏览器组件
  → hooks/*（TanStack Query：queryKey、mutation、toast、refreshEventData）
    → lib/api/*（supabase-js，匿名公钥 + 用户 session，受 RLS 约束）
      → Postgres（RLS + 触发器 + RPC）

浏览器 → fetch('/api/...') → route handler
  → guardAI（登录、成员、body≤32KB、zod、AI 配额）
  → lib/supabase/server.ts（cookie session，仍受 RLS）
  → lib/ai/*（OpenAI / Perplexity）→ 记录 ai_usage / ai_insights

Vercel Cron（每分钟）→ /api/cron/event-search（CRON_SECRET）
  → lib/events/search-worker.ts（service role，绕过 RLS，租约制处理搜索任务）
```

### 5.1 Supabase 客户端

- 浏览器：`lib/supabase/client.ts` 的 `createClient()`（`@supabase/ssr` 内部缓存）。`lib/api/*` 旧模块用模块内懒单例 `getSupabase()`，新模块直接调 `createClient()`，两种都可以，**禁止在模块顶层创建**。
- 服务端：`lib/supabase/server.ts` 的 `await createClient()`（读 cookie）。用于 route handler、`(dashboard)/layout.tsx`、`lib/ai/*`、auth callback。
- Service role：只在 `lib/events/search-worker.ts`（带 `import 'server-only'`）。

### 5.2 认证与访问

- `lib/supabase/middleware.ts`：每个请求 `getUser()`；公开路径：`/`、`/login`、`/reset-password`、`/contact`、`/about`、`/help`、`/auth/*`、`/share/*` 和静态资源；未登录访问 `/api/*` → `401 {error:'Unauthorized'}`，其他路径 → `/login?next=<原路径>`；`/api/cron/event-search` 免会话（用 CRON_SECRET）。
- 登录方式：邮箱 + 密码（含注册 `?mode=signup`、忘记密码邮件、重设密码）。**没有 OAuth / 2FA**。
- `lib/auth/next-path.ts` 的 `safeNextPath` 只接受站内路径。
- `(dashboard)/layout.tsx`：`rpc('is_eventra_member')` 为 false 时渲染 `TeamAccessNotice`（中英双语，含重新检查/切换账号）。
- 前端判断管理员：`useIsAdmin()`（调用 `is_eventra_admin` RPC），只用于显示按钮。

---

## 6. 数据模型

迁移按顺序（另有 `20261109010000_lock_follow_up_records.sql`：锁定遗留表；`20261207010000`–`20261207050000`：展会库，见 8.4）：

1. `20260813010000_eventra_production_baseline.sql`：pg_dump 基线（枚举、18 张表、触发器、bucket）
2. `20260906010000_security_and_integrity.sql`：团队成员模型、RLS 重建、所有权触发器、AI 表、核心 RPC、存储策略
3. `20260906020000_template_transactions.sql`：`save_email_template`、复制模板 RPC 包装
4. `20260906030000_activity_defaults.sql`：`lead_activities.created_by` 默认值
5. `20260906040000_reliable_search.sql`：搜索任务、导入台账、队列批准（无 BEGIN/COMMIT）
6. `20260906050000_search_review_dedup.sql`：批准时按 editionKey 去重（无 BEGIN/COMMIT）
7. `20260927010000_template_soft_delete.sql`：模板软删除 RPC
8. `20261024010000_saved_search_results.sql`：收藏的搜索结果
9. `20261025010000_admin_role.sql`：`role` 列、`is_eventra_admin()`、管理员例外

### 6.1 核心表

| 表 | 用途 | 关键列 / 注意 |
|---|---|---|
| `events` | 活动组合 | `owner_id`（必填，无 FK，所有权键）；`name`、`event_type`（自由文本，分类见 `lib/events/taxonomy.ts`）；`status`（无约束：draft/planning/planned/upcoming/live/completed/canceled）；`start_date`/`end_date`（date，CHECK end≥start）；`engagement_type`（CHECK：Sponsor/Exhibit/Attend/Speaking/Follow；**是参与记录的镜像**，由触发器与 `company_participations.participation_type` 双向同步，见 8.6）；`discovery_priority`（High/Medium/Low）；`source`（manual/ai_discovered）；`url` **和** `website_url`（重复列：`eventInsert` 与编辑页写两列同值；AI 导入和队列批准只写 `website_url`，`url` 为空。读取时用 `website_url ?? url`）；`metadata.search`（导入的完整搜索结果，含 `editionKey`/`seriesKey`）；`share_token`/`share_expires_at`；预算与目标/实际线索、收入；`deleted_at`（部分代码遵守）；时间戳是 `timestamp without time zone`，**无 updated_at 触发器** |
| `tasks` | 活动任务 | `event_id` 必填（级联删除）；`assigned_to`（→ users，所有权键）；`status` CHECK：draft/pending/in_progress/review/done/archived；`priority`：low/medium/high/urgent；`payment_status`：unpaid/partial/paid；`due_date`、`estimated_cost`、`actual_cost`、`vendor_company`、`contact_person`、`completed_at`、`archived_at`；`description` 内嵌 module/reminder 标记 |
| `task_checklist_items` | 任务清单 | `task_id`、`title`、`is_completed`、`position` |
| `task_collaborators` | 任务协作者 | `task_id`、`user_id`、`role`（UI 未使用） |
| `leads` | 线索 | `owner_id`（默认 auth.uid()）；`event_id` 可空；`first_name`/`last_name`/`email`/`company` 必填；`priority`（hot/warm/cold，无约束）、`stage`；`(event_id, normalized_email)` 部分唯一；AI 字段 `ai_summary`、`extracted_needs` 等；`last_contacted_at` |
| `lead_activities` | 线索时间线 / 备注 | `activity_type`（如 note、email_sent）、`activity_data jsonb`、`created_by` |
| `event_comments` | 活动评论 | 作者以 `author_email` 识别（= `auth.email()`），无编辑 |
| `assets` | 文件库 | `uploaded_by`（所有权键）、`event_id`/`task_id`（SET NULL）、`file_url`（存的是公共 URL 形式，读取时转 1 小时签名 URL） |
| `users` | auth 用户的资料镜像 | `id`、`email`、`name`；由 `handle_new_user` 触发器填充；**包含历史人物，不等于成员** |
| `eventra_members` | 团队白名单 | `user_id`、`role`（member/admin）；前端无写权限 |
| `company_intelligence` | 每用户一行的公司信息（AI 上下文） | 产品、行业、ICP、差异点、AI 行为规则等 jsonb |
| `email_templates` + `_subjects` / `_blocks` / `_ctas` | 邮件模板 | 枚举：category(follow_up/warm_up/product_info)、goal、tone、language(en/zh/bilingual)、status(active/disabled/archived)、block_type、cta_type；`is_system`、`version`（乐观锁）、`deleted_at`（软删除） |
| `event_search_jobs` | 异步 AI 搜索任务 | `user_id`、`environment`（区分生产/预览 worker）、`criteria`、`status`(queued/running/completed/warnings/failed/cancelled)、`stage`、`candidates`/`results`/`warnings` jsonb、`counts`、`lease_token`/`lease_until`/`attempts` |
| `event_search_imports` | 导入幂等台账 | PK(job_id, result_id) → event_id 或 queue_id |
| `event_discovery_queue` | 团队审核队列 | `type`(NEW/DUPLICATE/UPDATE)、`status`(PENDING/APPROVED/REJECTED)、`event_data jsonb`、`existing_event_id`、`imported_event_id` |
| `saved_search_results` | 收藏的搜索结果 | `user_id`、`job_id`、`result_id`、`result`（快照，≤256KB）；仅本人可见 |
| `ai_usage` / `ai_insights` / `ai_request_limits` | AI 调用日志 / 缓存洞察 / 配额计数 | 配额只能经 `consume_ai_request()` 修改 |

**展会库（Eventra Library，原名 Event Atlas；代码、表、API 仍用 `atlas` 前缀，迁移 `20261207010000`–`050000`，页面与流程见 8.4）。** 两层：展会本身的客观信息（与是否参加无关）和公司自己的参与记录。

| 表 | 用途 |
|---|---|
| `event_series` / `event_editions` | 展会系列（如 Ai4）和某一届（如 Ai4 2027）。`series_key`/`edition_key` 对应搜索流水线的同名键；`event_editions.legacy_event_id` 指向迁移来源的 `events` 行 |
| `edition_audience`、`edition_logistics` | 每届一行：规模与观众画像；场地、货运、服务商、线索采集方式 |
| `sponsor_packages`、`edition_deadlines`、`ticket_types` | 参展/赞助档位与价格；各类截止日期；票种 |
| `edition_exhibitors`、`edition_speakers`、`edition_sessions` | 展商与赞助商、演讲嘉宾、议程 |
| `organizer_contacts` | 主办方对接人（挂系列或届，仅内部） |
| `sources`、`edition_documents`、`edition_news` | 信息来源（网页或上传文件，上传文件必须 `visibility='internal'`）；资料与解析状态；动态 |
| `edition_facts`、`edition_changes` | 每个字段值的出处与原文引用；检测到的变更与审核状态 |
| `company_participations`、`participation_costs` | 公司与某一届的关系（watching/exhibitor/sponsor/attendee/speaker/declined/withdrawn/not_pursued，阶段 initial→completed），可选关联 `events`；费用明细 |
| `company_watchlist` | 竞品 / 目标客户 / 伙伴标注 |
| `participation_attendees`、`attendee_stays`、`participation_reviews` | 公司历年档案（迁移 `20261211010000`）：每届谁参加（可关联成员，也可只写名字）、每人的住宿（金额按「分」，未知为 NULL）、会后复盘（评分、明年是否再去、线索数）。**按公司隔离**：`organization_id` 由触发器从会话取，不信请求里的值；添加人或本公司管理员可删 |
| 视图 `atlas_missing_required` | 每届仍缺的“必有”字段（必有字段在表里允许为空，以便先存半成品） |

权限：成员可读写，只有管理员能删除，worker 用 service role。

遗留未用表：`event_assets`（被 `assets` 取代）、`meetings`、`follow_up_records`（线索沟通记录，代码未使用；基线曾对 anon/authenticated 开放，已由迁移 `20261109010000_lock_follow_up_records.sql` 锁定为仅 service role 可访问）。

### 6.2 权限模型（RLS）

- `is_eventra_member()` / `is_eventra_admin()`：SECURITY DEFINER 辅助函数，所有策略都用它们。
- 主要业务表：**任何成员可读、可新增、可修改**（`team_read` / `team_insert` / `team_update`）。
- 删除（`owner_delete` 等）：

| 表 | 谁能删 |
|---|---|
| events、leads | owner 或 admin |
| tasks | admin、任务负责人或所属活动 owner |
| assets | 上传者或 admin |
| 清单项、协作者 | admin、任务负责人或活动 owner |
| 评论 | 作者（按邮箱）或 admin |
| 线索活动 | admin 或线索 owner |
| 邮件模板 | 创建者（非系统模板）或 admin（含系统模板），经 RPC |
| 审核队列 | 不能删，拒绝 = 改状态为 REJECTED |

- **所有权触发器**（触发器名 `protect_ownership`，函数 `public.protect_eventra_ownership()`；events/leads/tasks/assets/event_assets，BEFORE INSERT/UPDATE）：函数只认识三种 owner 列：`owner_id`、`uploaded_by`（assets 类）、`assigned_to`（tasks）；插入时 owner 键必须是自己；非 owner 修改时不能改 owner 键、`event_id`（例外：owner 解绑自己活动下的记录）、`deleted_at`、`share_token`、`share_expires_at`、`file_url`。**admin 和 `auth.uid()` 为空（service role / SQL 编辑器）时直接放行。** 任务的 "owner" 指所属活动的 owner。
- 存储 bucket `event-assets`：私有，25MB，限定 MIME；路径规则 `{uid}/{timestamp}_{rand}.{ext}`；成员可读，只能写自己目录（admin 可改删任意文件）。

### 6.3 RPC（数据库函数）

| 函数 | 调用方 | 作用 |
|---|---|---|
| `is_eventra_member()` / `is_eventra_admin()` | layout、guard、`useIsAdmin` | 身份判断 |
| `consume_ai_request()` | `guardAI` | 每人每分钟 20 次、每 UTC 日 500 次 |
| `delete_events_atomic(uuid[])` | `/api/events/bulk-delete` | 1–100 个，全部须为本人（或 admin）所有，事务内解绑/删除子记录后硬删除 |
| `get_shared_event(token)` | `/share/[token]`（匿名可调） | 返回裁剪后的公开字段 |
| `mark_lead_sent(lead_id, subject)` | 邮件编辑器 | 记录手动发送 |
| `save_email_template(jsonb)` | 模板编辑 | 事务性保存模板及子表；`expected_version` 不符报 40001 |
| `soft_delete_email_template(id)`、`rpc_duplicate_email_template(id, name)` | 模板 | 软删除 / 复制 |
| `create_event_search` / `cancel_event_search` / `retry_event_search` | `/api/discover-events/*` | 每人同时最多 1 个进行中任务；条件 ≤24KB；create 和 retry 在 SQL 内部消耗 AI 配额（所以搜索路由调用 `guardAI` 时传 `consumeQuota:false`）；retry 只接受 failed / warnings 状态 |
| `claim_event_search(env, id)` | worker（service role） | `FOR UPDATE SKIP LOCKED`，6 分钟租约，最多 4 次尝试 |
| `import_event_search(job, result, queue, tasks)` | `/api/discover-events/import` | 幂等导入到组合（含 ≤50 个任务）或审核队列；按 editionKey 去重；创建的任务没有负责人 |
| `approve_discovery_item(id, payload, tasks)` | Review 队列 | 幂等批准；同 editionKey 已存在则关联 |

### 6.4 新迁移的写法要求

- 文件名 `YYYYMMDDHHMMSS_描述.sql`，排序在已有文件之后；用 `BEGIN; ... COMMIT;` 包裹。
- **必须能在 PGlite 测试环境跑通**：只可使用测试桩提供的角色 anon/authenticated/service_role、`auth.users(id, email, raw_user_meta_data, email_confirmed_at)`、`auth.uid()`、`auth.email()`、`auth.role()`、`extensions.uuid_generate_v4()`、`storage.buckets`、`storage.foldername()`、`storage.objects(bucket_id, name)`；不要 `CREATE EXTENSION`、`auth.jwt()`、pg_cron、pg_net、vault。
- 替换已有函数前，先对比线上版本和仓库版本是否一致（曾发生过线上手动建过函数、迁移记录缺失的情况，需要 `supabase migration repair`）。
- 在 `tests/database.test.ts` 加对应测试（用 `asUser(db, id)` 切换身份）。

---

## 7. 前端约定

### 7.1 数据获取与缓存

- 每个领域一个 hook 文件（`src/hooks/useX.ts`），mutation 模式统一：`onSuccess` → 失效缓存 + `toast.success`；`onError` → `toast.error`。
- 常用 query key：`['events']`、`['event', id]`、`['tasks', filters]`、`['tasks','event',id]`、`['tasks', id]`、`['leads']`、`['lead', id]`、`['lead-activities', id]`、`['assets', filters]`、`['users']`、`['users', id]`、`['user']`、`['current-user-email']`、`['is-admin']`、`['company-intelligence']`、`['event-comments', id]`、`['checklist', taskId]`、`['collaborators', taskId]`、`['discovery-queue']`、`['eventpulse-events']`、`['eventpulse-task-summary']`、`['eventpulse-review-count']`、`['email-recommendation', leadId]`、`['ai', …]`（`hooks/useAI.ts`）、模板用 `emailTemplateKeys` 工厂。
- `refreshEventData(queryClient)` 失效：`events`、`event`、`eventpulse-events`、`eventpulse-task-summary`、`eventpulse-review-count`、`tasks`、`task`（`['task']` 没有对应查询）。另外 `review-queue-view.tsx` 和 `eventpulse-detail-sheet.tsx` 里失效的 `['discover-events']` 也没有对应查询，是残留。
- Discover 搜索不用 TanStack Query：`find-events-view.tsx` 用本地 state + 进行中时每 3 秒轮询 `/api/discover-events`。

### 7.2 UI 规范

- 工作区布局：`AppShell`（左侧 `w-56` 深色侧栏 `#111827` + 顶部 `h-16` 栏）；页面内容自带 `px-4 sm:px-6` 内边距。
- 全局样式 `src/app/globals.css`：HSL token（亮/暗）、`.eventra-workspace`（14px 基准、表格、输入框、焦点）、按钮类 `.workspace-action`（lime 主按钮）和 `.workspace-secondary`；移动端最小触控高度 44px。
- 字重只用 400/500/600；暗色模式用 `dark:` 类。新组件优先用语义 token（`bg-card`、`text-muted-foreground`、`border-border`）。
- 图标：lucide-react；提示：sonner；对话框/抽屉：shadcn `Dialog` / `Sheet`；下拉：`DropdownMenu`。
- 未知值显示 `Unknown`，不显示 0 或空白；不展示编造的统计数字。
- 导出：`lib/export.ts`（CSV 公式注入防护；活动导出实际是 XLSX）；PDF 在 `events/[id]/layout.tsx`。
- 邮件模板预览：`lib/safe-preview.ts` 先转义再插入，不要直接把用户内容放进 `dangerouslySetInnerHTML`。

### 7.3 写入规则

- 活动：`insertOwnedEvent` / `eventInsert`（字段白名单、`url = website_url`、owner = 当前用户）；删除走 `/api/events/bulk-delete`，错误用 `eventDeleteFailure` 映射。
- 任务：`insertAssignedTask`（负责人默认当前用户，保证创建者能删除）；`seedDefaultEventTasks` 生成 28 个起步任务（按标题幂等）。注意 `seedDefaultEventTasks`、`import_event_search`、`approve_discovery_item` 创建的任务都不设负责人，只有活动 owner 或 admin 能删；模块定义 `lib/tasks/modules.ts`（strategy、budget_planning、marketing、sales、logistics_operations、execution、follow_up、analytics_roi）。
- 文件：`lib/api/assets.ts`（上传到 `{uid}/`、类型白名单、按扩展名补 content-type，修复 Windows CSV）。

---

## 8. 各模块实现要点

### 8.1 Discover（`components/events/`）

| 文件 | 职责 |
|---|---|
| `find-events-view.tsx` | 总控：两种模式、条件 chips、历史任务、进度、结果分类标签（Strict / Needs Verification / Excluded / Saved）、导入、收藏、详情页切换、右侧证据面板（≥1280px 常驻，否则抽屉）|
| `search-filters.tsx` + `advanced-search-controls.tsx` | 左侧筛选（日期、地区多选、国家/州/市、行业、技术、类型、形式、受众、主办方）与高级筛选抽屉（prefer/require 规则）；`advancedRequest` 计数器用于“Add filter”打开抽屉 |
| `discover-result-card.tsx` | 结果卡片：收起态（名称、日期、地点、类型·形式、状态、Save、View event、导入状态）/ Show details 原地展开（About、演讲人/国家/参会数、来源、数据质量、Visit official website）|
| `search-result-details.tsx` | View event 打开的站内活动详情页；Back to events 保留列表的筛选与滚动位置（列表保持挂载，只是隐藏）|
| `specific-event-search.tsx` | 精确查找：单输入框（名称或 URL）、5 步进度、届次排序标签 Best match / Possible match / Past edition（`rankEditions`）|
| `field-evidence-sheet.tsx` | `EvidencePanel`（Field Evidence / Raw Sources 两个标签）、`FieldEvidenceSheet`（抽屉）、`EvidenceBadge` |
| `search-import-dialog.tsx` | 导入确认：去重检查、组合 vs 审核队列、是否生成 {count} 个任务 |
| `review-queue-view.tsx` | 审核队列 |
| `search-ui.tsx` | 共用：相对时间、日期区间格式、地点、官方来源判断、`EventThumb`（og:image 或日期卡片）、`SearchStepper` |

### 8.2 My Events / Portfolio（`app/(dashboard)/discover/page.tsx`）

`?view=` 由 `useSearchParams` 驱动（`switchView` 用 `history.replaceState`）。分页拉取全部活动和任务、多维筛选、行内修改、批量修改/删除、导出、详情抽屉 `eventpulse-detail-sheet.tsx`、Insights（未来 30 天、组合分布、疑似重复 `lib/events/duplicates.ts`）。

### 8.3 其他模块

- **活动详情** `events/[id]/`：Overview（AI 分析 `analyze-event`、评论）、Tasks（`event-tasks-tab.tsx`，含 AI 依赖分析）、Email、Risks（`analyze-risks`，结果不保存）、Insights；头部操作在 `layout.tsx`。
- **任务** `tasks/`：8 模块分组、多维筛选（列表分页按钮目前是禁用的占位）、AI 任务生成器、详情页（行内编辑、清单、协作者、预算、附件、提醒）。提醒由 `components/tasks/task-reminder-notifier.tsx` 每 30 秒检查并弹 toast，开关存在 localStorage。
- **线索** `leads/`：搜索/筛选/分页、新增、CSV 导入（≤1000 行/5MB，AI 处理在浏览器跑）、导出、批量状态、批量 AI 摘要、详情（AI 概览、推荐、备注时间线、邮件页签）。**还没有编辑/删除入口。**
- **邮件**：`components/email/email-composer.tsx`（模板推荐、AI 草稿、主题行、复制、`mark_lead_sent` 手动标记）。**不实际发信。**
- **模板** `components/email-templates/`：创建/编辑（乐观锁）、复制、启停、软删除；所有者或 admin 才显示编辑/删除。
- **公司信息** `settings/company-intelligence`：三个页签，30 秒自动存草稿；被部分 AI 服务注入为系统提示（`lib/ai/company-context.ts`）。
- **Reports** `analytics/`：客户端从 events + leads 计算，无日期范围/导出。

### 8.4 展会库 Eventra Library（`/library`、`/library/[id]`）

2026-12-08 由 Event Atlas 改名（与竞品 ExhibitHub 的 “Atlas Event Database” 撞名）。只改了界面文字和页面地址；表名、`lib/atlas/*`、`/api/atlas/*`、cron 路径和存储桶仍叫 atlas，不要为改名去动它们。

设计文档在仓库外（Claude Docs「Eventra AI 展会库」）。数据表见 6.1 的展会库表格。

**页面**
- `/library`（`app/(dashboard)/library/page.tsx`）：Upcoming / Past / Dates TBA / All 标签；搜索、参与情况、类别、年份、「缺必填信息」「有待审核更新」筛选；筛选写在 URL（`lib/atlas/filter.ts`）。
- `/library/[id]`：一届展会的全部信息。有数据的分组显示成卡片，没有数据的分组合成一行「Not collected yet」。右侧是一张只读的公司卡片（`participation-panel.tsx`：是否有记录、负责人、费用合计，链接到 My Events 编辑）和主办方联系人。编辑展会信息用 `edition-edit-dialog.tsx`（系列字段对所有届生效，会明确提示）。

**两条数据来源，规则相同：每个值都必须逐字引用原文**（`lib/atlas/extraction.ts`）
1. **上传资料**（`documents-section.tsx` → `POST /api/atlas/documents/[id]/parse`）：文件存私有桶 `atlas-documents`（25MB；PDF/Word/Excel/txt/eml/图片）；同一届重复上传同一文件会提示（按 sha256）。合同、发票、平面图和图片只存不读。读取 = `document-text.ts` 抽文本（PDF 带 `[[page N]]` 页码）→ gpt-4o-mini 严格结构化输出（`EXTRACTION_JSON_SCHEMA`）→ `parseRawExtraction` 逐项校验 → `verifyExtraction` 核对引用。结果存 `edition_documents.extraction`，状态 `review`，**人工勾选后**由 RPC `apply_atlas_document` 一次性写入（全有或全无，只能一次）。
2. **官网抓取**（`crawl-worker.ts`，cron `/api/cron/atlas-crawl` 每小时第 17 分；编辑页「Refresh now」走 `/api/atlas/editions/[id]/crawl`）：`claim_atlas_crawl` / `claim_atlas_crawl_one` 租约 30 分钟；首页 + 最多 5 个子页（`site-pages.ts` 按赞助、日期、报名、场地、议程、关于挑选，只限同站）；页面哈希按**每一届**记在 `event_editions.crawl_pages`（相邻两届常共用一个官网），没变的页不再调 AI。合并规则 `merge.ts`：空字段直接填；日期、地点、人数等与现有值不同 → `edition_changes` 待审核（编辑页「Keep current / Use new value」，RPC `review_atlas_change`）；自由文本只填空不提变更；列表项去重后新增。失败写 `crawl_error`，3 天后重试；按距开幕远近 30/14/7 天再访，结束后不再访。

**防编造规则（改代码不得破坏，`tests/atlas.test.ts` 覆盖）**
- 引用必须在原文里（容忍换行、引号、破折号差异）；找不到就丢弃并计入「discarded」。
- 数字必须出现在引用里（$14,000 ↔ 14000，100 不能匹配 $1,000）；日期的日和月必须写在引用里（"[INSERT DATE]" 不算）；城市、国家、场馆名必须字面出现在引用里（不能从 "Austin, Texas" 推出 "USA"）。
- 展会本身的日期必须在该届年份内（结束日可跨到次年 1 月）；截止日期在开幕前 400 天内（日期未知时须在当年）；引用里写着同名展会的另一个年份（"NeurIPS 2026"）的任何值都不要。**过去的届次永远不抓官网**（官网展示的是最新一届）。
- 观众构成的每个百分比都必须写在引用里；城市不能是美国州名。
- 观众人数等为 0 视为未说明（官网动画计数器）；人数必须带说明对象的词（"50+ leading experts" 不是 50 个展商）；观众构成没写百分比就不存。
- 开放时间必须含具体时刻；场馆、地址、酒店、货运等文字必须原样出现在引用里（不能只引一个标题）。
- 名称含 pass / ticket / registration / early bird / regular price 的「套餐」归入门票。
- 合并时同一地点的不同写法（USA / United States、McCormick Place / … Convention Center）不算变更；只知道月份时，同月的确切日期直接填入。
- 严格输出把未说明的字段填成空引用，这表示「未说明」，不算丢弃。

**踩坑记录**
- `server-only` 由 Next 提供，纯 Node 脚本 import 会失败；本地手动跑 worker 时复制一份去掉该行。
- 有的官网拒绝机器请求（如 amia.org 返回 403）。不要伪装浏览器；这类展会靠上传资料。官网上的 PDF 招展书目前不自动下载。
- 种子数据：2026-12-07 从 Eventra 107 条活动（`legacy_event_id` 关联，DIW 两条合并为一届）和 OneSource_2026_Events_Tracker 导入。导入脚本含联系人邮箱等内部信息，**不在仓库里**。
- Eventra 里标为参展/赞助但追踪表没有记录的 13 场，参与记录是 `watching` 并在决策备注里写明「待确认」。

**展会库与 My Events 的分工（2026-12-11 定）**
- 展会库只放展会本身历年的客观信息，不绑定任何公司；My Events 是公司层：历年是否参加、费用、住宿、谁参加、复盘。展会库详情页右侧只留一张只读卡片链接到 My Events，公司数据的编辑都在 My Events。
- `company_participations` / `participation_costs` 还没有 `organization_id`（`edition_id` 全局唯一），第二家公司接入前要改。
- demo 数据：`supabase/demo/participation_history_demo.sql` 手工执行，只填还没有记录的参与，全部 `is_demo = true`、名字以 `(demo)` 结尾；文件头有清除语句。界面显示这些行时必须标出 Demo。

**常见改动**
- 加一个展会字段：迁移加列 → `types.ts` / `api/atlas.ts` 读取 → 详情页显示 → 若要抽取，在 `extraction.ts` 的 `FACT_VALUES` 与 `EXTRACTION_JSON_SCHEMA` 同时加，并决定是否进 `merge.ts` 的 `REVIEWED`；`apply_atlas_document` 与 `review_atlas_change` 的字段白名单也要加。
- 新的文档类型：`atlas-documents.ts` 的 `DOCUMENT_TYPES`（和数据库 `edition_documents.doc_type` 的 CHECK）。

### 8.5 出差申请 Trips（`/trips`、`/trips/new`、`/trips/[id]`、`/settings/travel`）

迁移 `20261208010000_trip_requests.sql`（已应用到生产库），设计见设计文档「出差申请与参会准备（R1）」。

**流程**：员工从展会库某一届点「Plan a trip」或 Trips → New trip → 选目的和日期 → 门票 / 机票 / 酒店 / 交通、餐费、其他 → 提交给直属主管（`submit_trip_request`）→ 主管批准 / 退回 / 驳回（`decide_trip_request`，必须带当时看到的 `version`）→ 付款负责人逐项记录已订 / 已付和实际金额（`record_trip_booking`）。员工可撤回（`withdraw_trip_request`，已开始办理就不行）或取消（`cancel_trip_request`，已订的项保留给付款人处理）。

**多公司**：这是第一个按公司隔离的模块。`organizations`（OneSource 是第一家，`eventra_members.organization_id` 全部指向它）、`current_org_id()`、`is_org_admin()`、`is_org_payer()`。新增的公司数据表都带 `organization_id`；展会库的表（含新的 `edition_hotels` 官方酒店）所有公司共用。

**规则（数据库强制，`tests/database.test.ts` 覆盖）**
- 工作流字段（状态、版本、审批人、总额、超标）和办理字段（订票状态、实际金额、确认号）只能通过上面 5 个函数改；触发器 `guard_trip_request` / `guard_trip_item` 拦截直接更新（函数内用 `set_config('eventra.trip_workflow','on',true)` 放行）。
- 提交时在数据库里从已存的费用项重算总额和超标：酒店房价 ≤ 额度 × 同住人数；餐费合计 ≤ 每日标准 × 天数。超标必须写理由；出行日期超出展会前后 `flexible_days` 天必须写理由。没填金额的项（NULL）不能提交——未知永远不是 0。
- 金额一律按「分」存 `bigint` + 币种。日期是日历日期，晚数和天数按日期差算（`lib/trips/plan.ts`，不经过毫秒）。
- 可见范围：本人、提交给的主管、本公司管理员、批准后的付款负责人。别的公司什么都看不到。每人每届只能有一份进行中的申请。
- 主管只能由管理员设置；付款负责人必须是本公司成员；不能审批自己的申请。

**推荐逻辑**（`lib/trips/plan.ts`，`tests/trips.test.ts` 覆盖）：日期 = 开幕前一天到闭幕后一天（展台人员从搭展日）；门票按目的推荐，排除限定资格的票（学生、学术、初创、政府…）和已过期的早鸟价，展台人员优先用公司方案附带的参会证（从 `sponsor_packages.benefits` 解析数量）；最近机场是内置城市表；Google Flights 和 Booking.com 链接带好日期和每晚上限。这些只是建议，实时报价还没接。

**常见改动**：改额度规则 → `submit_trip_request` 和 `policyIssues` 两处同步改；加费用类型 → 迁移里 `kind` 的 CHECK + `plan.ts` 的 `TripItemKind` / `KIND_LABELS`。

**和展会库、Discover 的关系**：Discover 导入的活动由数据库触发器自动加进展会库（迁移 `20261208040000`），活动页右上有 Eventra Library 链接；手工建的活动点「Add to Library」。官方酒店来自三条路：成员手工录入、官网抓取（先读 hotel/housing/accommodation 页）、上传资料审核（`apply_atlas_document` 写入，已有同名酒店不覆盖）。

**公司资料**（迁移 `20261208030000`）：每家公司一份 `company_intelligence`，成员都能读写，`user_id` 是最后修改人；`getCompanyContext()` 读的就是这一份。线索评分没有公司资料时返回 409 并提示去填写，绝不用替代资料。

### 8.6 My Events 历年档案（`/my-events`、`/my-events/[id]`）

单位是展会系列，不是某一届。数据来自一条查询（`lib/api/my-events.ts` 的 `SELECT`）：系列 → 各届 → 公司参与 → 费用、参加人（含住宿）、复盘。

- **汇总都在 `lib/my-events/history.ts`**（`tests/my-events.test.ts` 覆盖）：`editionSummary` / `seriesSummary`。金额一律换成「分」按币种分别相加，不同币种不合并；没填金额的住宿不计入合计并单独提示（未知不是 0）；取消的人不计人数和住宿；每条线索成本只在有线索数、单一币种且没有未知金额时才给。
- **补录**：`components/my-events/history-dialogs.tsx`（参加人、住宿、复盘）。保存一条 demo 记录会把 `is_demo` 清掉，变成真实记录。**参与方式和费用也在这里编辑**（`components/my-events/participation-dialogs.tsx` 的 `ParticipationDialog` / `CostDialog`，2026-12-19 从展会库搬来）：有记录的年份在 Decision 旁点 Edit、Costs 旁点 Add cost；没记录的年份点「Track this year」。展会库详情页右侧的 `participation-panel.tsx` 现在只读，只显示是否有记录、负责人、费用合计和去 My Events 的链接。
- **demo 标记**：任何含 `is_demo` 行的届次、展会和合计旁都显示 Demo 徽标和说明条，改界面时不要去掉。
- **参与方式只有一个事实来源**（迁移 `20261211030000_sync_engagement.sql`）：以 `company_participations.participation_type` 为准，`events.engagement_type` 是它的镜像。活动和参与记录通过 `event_id` 或该届的 `legacy_event_id` 关联；改任一边，触发器把另一边改成对应值（sponsor↔Sponsor、exhibitor↔Exhibit、attendee↔Attend、speaker↔Speaking、watching↔Follow）。规则：declined / withdrawn / not_pursued 在活动上显示 Follow，活动改成 Follow 不会把这三种改回 watching；没标参与方式的活动不会因为进了展会库就被标成 Follow；活动改成参加类型而记录没有负责人时，负责人取操作者（无会话时写 `Not assigned`）；「Add to Library」新建的记录沿用活动已有的参与方式。`align_event_engagement()`（仅 service role）按参与记录修正已有活动，2026-12-11 上线时修正了 16 场。写入后前端用 `refreshEventData` 一并刷新 `['atlas']` 和 `['my-events']`。
- **导出**（My Events 列表、展会档案页、展会库列表右上角的 Export）：先筛选，可再勾选行；没勾选就导出当前显示的全部，被筛掉的行即使之前勾过也不导出。格式 Excel（`lib/export-file.ts` 的 `downloadWorkbook`）或 Markdown。内容由纯函数生成，`tests/export.test.ts` 覆盖：
  - My Events → `lib/my-events/export.ts`：Excel 五个工作表（By year、Costs、People、Lodging、Reviews），Markdown 每个展会一节、每年一小节。**默认不含 demo 行**，合计也只按真实行重算；勾「Include demo data」才带上，并逐行标出。
  - 展会库 → `lib/atlas/export.ts`：只有展会客观信息，不含任何公司参与或费用；只知道月份的日期不写成具体某天。
  - 新增可导出的列表：用 `lib/export-tables.ts` 的 `Sheet` 描述表格，界面用 `components/export-menu.tsx` 的 `ExportMenu` / `RowCheckbox` / `SelectionBar`。
- **导入历史**（`/my-events/import`，仅管理员；迁移 `20261211040000_history_import.sql`）：上传公司自己的追踪表（.xlsx / .csv，≤10MB），三步：确认各列含义 → 逐个展会核对 → 写入。
  - **文件不上传**：`lib/my-events/import-file.ts` 在浏览器里读成单元格网格。只有表头和每列最多 5 个示例值发给 `POST /api/my-events/import/columns`（gpt-4o-mini，提示词在 `lib/my-events/import-prompt.ts`）。**AI 只负责说每一列是什么**，之后所有写入的值都由代码从单元格读出，AI 没有机会改数字、人名或日期。AI 不可用时用 `guessColumns` 按表头猜，界面上每列都能手工改。
  - **读取规则**（`lib/my-events/import.ts`，`tests/history-import.test.ts` 覆盖）：按「展会名 + 年份」合并多行；年份依次取年份列、开始日期、展会名里的年份、工作表名。金额读不出（TBD、"about 5k"）就是未知并提示，0 不生成费用行；**币种只认写明的 ISO 代码，不从 $ 推断**，没写的由导入人为整个文件选一次。`3/4/2025` 这种分不清月日的日期不采用，只用年份。人数（"3"）不是人名。多行说法不一致时用先出现的并提示。合计列在同时有分项时不导入（避免重复计算），预算列不算费用。
  - **住宿**：一行只有一个人时才生成该人的住宿记录；多人共用一个酒店金额时记成一条 `Lodging – 酒店名` 费用（分不清是谁的）。
  - **匹配展会库**（`matchEvent`）：只有名称或别名完全一致才自动选中；相似的只作为建议，必须由人确认。库里有这个展会但没有那一年 → 新增该年届次；库里没有 → 新建展会。年份、参与方式缺失时必须由人填，不默认。
  - **写入**：RPC `apply_history_import(p_file_name, p_items)`，仅本公司管理员，全有或全无。**不覆盖已有记录**：相同的费用（名称+金额+币种）、已有的人和住宿跳过；已有复盘只填空字段；参与方式与文件不一致时默认保留现有的，勾选才改。有真实数据写入的展会，其 demo 占位行会被删除。每行备注里写明来源（文件名、工作表、行号）。
  - **撤销**：每次导入记在 `history_imports`，写入的行带 `import_id`。`undo_history_import(p_import)` 删除该次导入新增的费用、人（连同住宿）、复盘，以及因此变空的参与记录和没人动过的新建届次/展会。填进已有复盘的字段和改过的参与方式不会还原。
  - **文档导入**（同一页面，PDF / Word .docx / txt / md / eml，每个 ≤4MB，一次最多 5 个；表格仍然一次一个、单独核对）：发票、酒店账单、报销单、展后总结、邮件等没有单元格可读，所以走另一条路，但**核对和写入与表格完全相同**。
    - `POST /api/my-events/import/document`（multipart，仅管理员；自己做登录、管理员和 AI 配额检查，因为 `guardAI` 只收 32KB 的 JSON）：`documentText` 抽文本（最多读前 60,000 字符，超出会提示）→ gpt-4o-mini 严格结构化输出（`lib/my-events/import-document.ts` 的 `DOCUMENT_RESPONSE_SCHEMA` / `buildDocumentPrompt`）→ `verifyDocumentEvents` 逐条核对。**文件不落盘、不入库**，接口只返回读到的内容。多个文档由页面逐个发送（每个算一次 AI 请求），一个失败不影响其余，失败原因列在核对页。
    - **防编造规则**（`verifyDocumentEvents`，`tests/history-import.test.ts` 覆盖，改代码不得破坏）：模型给的每个值都要带逐字引用；引用必须在原文里；金额必须出现在引用里；日期的日和月必须写在引用里；人名、展会名必须出现在引用里；参与方式必须能从引用的字面读出来（"We exhibited" → exhibitor）；线索数 / 会议数的引用里必须有对应的词；「做得好 / 待改进 / 备注」只能是原文摘录，不能是模型的总结；供应商必须在原文出现过。**币种只认引用里写明的 ISO 代码**，`$` 不算，没写的由导入人统一选。引用里写着 estimate / not yet accepted / proposed / placeholder / budgeted 的金额不是费用。不满足的一律丢弃并计数，界面上按文件显示「N 个值因原文不支持而未采用」。
    - 年份取自日期、其次展会名引用里的年份、再次模型给出且原文里出现过的年份（这种会提示核对）；都没有就由人填。
    - **文档没写是哪个展会**（酒店账单、收据、没抬头的发票）：模型不得把内容挂到文中顺带提到的展会上。这类内容进一个「Event not named in 文件名」条目（`ImportEvent.unnamed`）：值照常核对，但**没有展会名、年份和展会日期**（入住日期、发票日期、发票编号里的数字都不是展会的），不能新建成展会库条目，由导入人在核对页选它属于哪个展会、填年份。酒店名被当成展会名的也按这类处理。什么都没核对出来的这类条目直接丢弃。
    - **从某个展会进入**：档案页右上「Import documents」和每一年卡片上的「Add from a document」（仅管理员）打开 `/my-events/import?event=<series id>&year=<年>`。此时表单多带一个 `event`（展会库名称，一行纯文本），提示词告诉模型「上传人说这份文档是关于这个展会的」，`verifyDocumentEvents(…, assumedEvent)` 把文档没点名的内容归到这个展会。**归属是人定的，值仍然逐条核对；年份仍然不猜**：用页面上选的年份（会标注「是你选的，不是文档里读到的」），或在该行手填。文档里点名的其他展会照常单独成行。
    - **住宿**：一条住宿要点名一位住客才记到这个人名下。住客的名字可以在 `quote` 里，也可以在单独的 `guest_quote` 里（账单抬头写住客、页脚写合计）；合计同理可以在 `total_quote` 里，但三段引用必须在同一页或相邻页。引用里写了 shared / 另一位同事的名字 → 合住，不归任何人。合住或没点名但有金额的记成 `Lodging – 酒店名` 费用。
    - **酒店账单不重复计**：同一份文档里若干费用行加起来正好等于某条住宿的合计（房费、税、杂费），这些行就是那张账单的明细，只记合计，并在该展会下提示。名称和金额都相同的行只导入一条（记录本身按「名称+金额+币种」去重，无法区分重复和真的两笔），并提示「列了 N 次」。
    - **多份文档合并**（`mergeDocumentEvents`）：同一展会同一年在几份文档里的内容合成一个条目；文档对同一展会叫法不同时，凡是能和展会库名称或别名**完全一致**匹配上的，先归到展会库名称下再合并（`underLibraryName`）。**不相加、不调和**：日期、参与方式、线索数、会议数、商机金额各文档不一致时用先读到的，并逐条提示；两份文档里名称和金额相同的费用只算一次；金额相同但名称不同的两条都保留并提示可能是同一笔；同一个人在两份文档里有不同住宿时只导入第一条并提示。每个值的备注里写它自己的文件名、页码和原文。
    - 核对页每个展会下有「Costs and people to import」（逐项勾掉不该导入的费用或人，住宿跟着人走；表格导入也有）和「What the document says」（每个值和它的原文、文件、页码）。
    - 已知局限：只是顺带提到的展会（"下一步参加 RSNA"）模型常常不列出来，要手工补；扫描件没有文字层读不了；账单上住客和入住日期不在同一行时，日期常常读不到（留空，不会写错）；模型偶尔把发票收件人当成参会人，靠核对页勾掉。
  - 还没做：新建展会时上传；公共信息（日期、地点）目前只用于新建届次，不会更新展会库已有届次；两行被人指到同一届时不会合并（数据库端会跳过重复项）。
- **出差并入档案**（迁移 `20261219010000_trips_join_history.sql`）：
  - 触发器 `trip_joins_history`：出差申请批准时，把出差人加进该届的参加人名单（关联成员和 `trip_request_id`，角色按出差目的：booth → Booth staff、speaking → Speaker，其余 Attendee）；该届还没有公司记录就新建一条 `attendee`，负责人是出差人。名单里已有同一个人（按成员或同名）就关联到那一行，不重复加。批准后又取消 / 退回 / 撤回的，名单上状态仍是 Planned 的改成 Did not go，已标 Attended 的不动。**任何冲突都不会挡住审批**（同名冲突时名单保持原样）。
  - 函数 `edition_travel_totals()`：按届、按币种返回本公司已批准出差的笔数、计划金额、已订/已付的实际金额、未定价项数。成员看不到别人的出差申请，所以只给合计，不含出差人和明细。档案页 Costs 下方单独显示一行，**不并入 Total recorded**：出差里的酒店可能同时被手工录成住宿，并进去会重复计算。
- 没做的：出差金额并入合计（要先解决与手工住宿记录的重复）。
- `npm run db:types` 在 Windows 上会失败并把 `src/types/database.ts` 清空（找不到 `supabase` 命令）；用 `npx supabase gen types typescript --linked --schema public` 先写到临时文件再覆盖。

---

## 9. 活动搜索流水线（最复杂的部分）

文档：`docs/reliable-event-search.md`。代码：`src/lib/events/search-*.ts`。

1. **条件** `search-contract.ts`：`searchCriteriaSchema`（strict；mode discover|specific；日期、国家/州/市、`regions`、类型、行业、技术、关键词 any/all/exclude、主办方、受众、includePast、advanced）。`SEARCH_FIELDS` = 核心字段 + 高级字段 + `PROFILE_FIELDS`（country_count、speaker_count、exhibitor_count，仅展示，不参与匹配和 Verified 判定）。
2. **创建** `POST /api/discover-events` → `create_event_search` RPC → 返回 202，用 `after()` 立即在本次请求里跑 worker。
3. **Worker** `search-worker.ts`：claim 租约 → **规划**：`planSearches`（gpt-5.4-mini）把条件拆成 8–12 句自然语言搜索（每个话题分开、地区拆到国家/片区、会议与展览分开），失败时退回固定拆分 `buildSearchQueries` → **展会库先行**：`search-library.ts` 取符合日期、地区、线下/线上、话题（`libraryTopics` 从筛选和请求文字里取，如 "AI, AI infrastructure and data center…" → AI / AI infrastructure / data center）的届次，最多 40 个，排在最前 → **联网找**：`discoverCandidates` 同时跑 OpenAI Responses + `web_search`（`EVENT_SEARCH_MODEL`，默认 gpt-5.5）和 Perplexity `sonar-pro`；OpenAI 每句在 110 秒内答完的再用 `previous_response_id` 追问一轮「还有哪些不在上面」（不重试，整体 170 秒内）→ 合并：展会库在前，其余轮流取、按名称（去年份、the、序数词）和网址去重，最多 150 个（加上用户给的 URL）→ 每批 8 个核验 → 每步 checkpoint（只更新持有 `lease_token` 的行）→ 215 秒预算用完就重新排队，交给每分钟的 cron 续跑 → 去重 → `completed` / `warnings` / `failed`。
4. **核验** `search-research.ts`：
   - `fetchPublicText`（`lib/security/public-fetch.ts`：每跳 DNS 固定、只允许公网单播地址、80/443 端口、512KB、≤3 次跳转、8 秒）；
   - 聚合站点（eventbrite、10times…）记为 third_party；
   - 官方归属（`official_edition`）两种证据之一：① 主办方网站链接到活动所在网站，且两站相同或活动页回链主办方，活动名和主办方名都出现在页面上（没给主办方网址时用活动网站首页）；② 活动有自己的网站：首页 `<title>` 第一段或 `og:site_name` 去掉年份和 Home/Welcome 后**等于**活动名（`siteIsNamedFor`）；
   - 最多再跟 2 个同域报名/赞助/演讲页面；
   - 取活动页 og:image 作为封面；
   - `gpt-4o-mini` 抽取字段，要求**逐字引用原文**；`validateEvidence` 校验引用确实在网页里，`valueSupported` 按字段类型校验上下文（日期须含年月日、价格须有票价语境等），不满足就降为 unverified。
5. **评估** `search-evaluation.ts`（2026-12-08 放宽，规则仍须有原文依据）：国家可由引用里城市后的美国州/加拿大省（", CA"、", Ontario"）确认，缩写只认大写（"US" 算，"join us" 不算）；只有用户筛选了线下/线上才检查，已核实的场馆城市算线下，hybrid 两边都算；话题用同义词（AI ↔ Artificial Intelligence、GPU/HPC → AI Infrastructure 等，仍是整词匹配）；类型 Summit ≈ Conference、Expo ≈ Trade Show，已核实的名称里写着 Expo/Summit 也算；名称的年份可以在引用的别处。`resolveField`（多个已核实值不一致 → `conflict`）；分类：任一必需条件失败 → **excluded**；任一必需条件未知、核心字段冲突或有警告 → **verification**；否则 **strict**。`seriesKey` = 系列名 + 主办方 + 官网域名；`editionKey` = seriesKey + 起止日期（日期确认后才有）。区域匹配用 `lib/events/regions.ts`。
界面默认显示 **All Results**（排除 Excluded，Strict 排在前），卡片上有各自的状态。
6. **导入** `POST /api/discover-events/import` → `import_event_search` RPC（幂等、去重、可选生成任务）；或进审核队列 → `approve_discovery_item`。

不变式（改代码时不得破坏）：绝不编造；Unknown ≠ No；prefer 规则只影响排序不排除；推断的受众不算已核实；不做汇率换算，不从 "$" 推断 USD；活动日期不能当截止日期；HTTP 200 不是证据；搜索本身从不写入组合，只有用户确认导入才写。

测试：`tests/search-evaluation.test.ts`（17 项）和 `tests/search-discovery.test.ts`（拆分搜索、合并去重、州/省、线下、话题同义词、类型、自有网站、名称清理）、`tests/search-library.test.ts`（话题提取、展会库匹配、展会库优先合并、规划输入）覆盖以上规则；改评估逻辑必须补测试。

实测（同一条件「2027 北美+欧洲 AI/数据中心」）：旧流程 Perplexity 一次搜索 2 个；#49（6 句 OpenAI）线上 40 个，只覆盖参照集（4 次不同方法合并去重的 168 个）的 23%；现流程（2026-12-09）规划 6 秒、找 130 秒，候选达到 150 上限，覆盖参照集 43%，另有 72 个参照集里没有的（含展会库 23 个）——满足条件的活动至少 240 个，所以 150 仍不是全部，结果页会提示收窄条件。核验 150 个约需 3 轮 worker（cron 续跑）。

---

## 10. AI 能力

- 守卫 `lib/api/guard.ts` 的 `guardAI(request, {consumeQuota?})`（body 大小、zod 和配额只在 POST 时检查，GET 跳过）：401 未登录 / 403 非成员 / 503 权限服务异常 / 413 请求体 >32KB / 400 JSON 或字段非法 / 429 超配额（`Retry-After: 60`）。它读取的是 body 的 clone，路由里仍可 `await request.json()`。
- 服务 `lib/ai/openai-service.ts`：懒加载 OpenAI 客户端（45 秒超时，重试 1 次）；`generateChatCompletion`（默认 `gpt-4o-mini`，返回 `{content, usage, error}`，供应商错误映射为安全文案）；`trackUsage` 写 `ai_usage`；`storeAIInsight` 写 `ai_insights`；`trackedChatCompletion`。
- Perplexity：`lib/ai/perplexity.ts` 只负责创建客户端；模型由调用方决定：活动发现用 `sonar-pro`（`search-research.ts`），活动分析同时用 `sonar-pro` 和 `sonar`（`event-intelligence-service.ts`）。
- 错误响应统一 `{ error: string }`；成功形状各路由不同。

| 路由 | 前端调用处 | 状态 |
|---|---|---|
| `ai/summarize-lead` | 线索列表、导入、线索详情 | 在用 |
| `ai/generate-email-draft`、`generate-subject-lines`、`recommend-email` | 邮件编辑器 | 在用 |
| `ai/analyze-event`、`analyze-risks` | 活动详情 | 在用 |
| `ai/generate-tasks`、`analyze-dependencies` | 任务页、活动任务页签 | 在用 |
| `ai/predict-completion`、`progress-insights`、`qualify-lead` | 只被未挂载的组件调用 | 实际无人用 |
| `ai/score-lead`、`generate-content` | 无（原 `/ai-demo` 演示页已删除；`useScoreLead`、`useGenerateContent` 仍在 `hooks/useAI.ts`） | 实际无人用 |
| `discover-events/parse` | Discover “Extract filters from text” | 在用（不记 ai_usage）|

**新增 AI 路由模板**（参照 `app/api/ai/summarize-lead/route.ts`）：

```ts
export async function POST(request: NextRequest) {
    const denied = await guardAI(request)
    if (denied) return denied
    try {
        const { leadId } = await request.json()
        const supabase = await createClient()          // 受 RLS 约束
        // ... 读取数据，拼 messages
        const { content, error } = await generateChatCompletion({
            messages, model: 'gpt-4o-mini', maxTokens: 1500, temperature: 0.4,
            feature: 'lead_summary', requestData: { leadId },  // 必须是 openai-service.ts 中 AIFeature 联合类型的值；新功能先在那里加
        })
        if (error || !content) return NextResponse.json({ error: error || 'Generation failed' }, { status: 500 })
        const parsed = mySchema.parse(JSON.parse(content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1)))
        return NextResponse.json({ success: true, ...parsed })
    } catch (e) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'Failed' }, { status: 500 })
    }
}
```

长任务：`export const maxDuration = 300`，用 `after()` 在响应后继续执行。

---

## 11. 常见开发任务食谱

**新增一个工作区页面**
1. 建 `src/app/(dashboard)/<name>/page.tsx`（客户端组件写 `'use client'`；如用 `useSearchParams` 要包 `Suspense`）。
2. 在 `app-shell.tsx` 的 `MAIN_NAV` 和 `PAGE_TITLES` 加入口和标题。
3. 数据用 hook + `lib/api`，见下一条。

**给已有表加字段并在页面使用**
1. 写迁移（6.4 节规则），必要时调整 RLS/触发器；在 `tests/database.test.ts` 加测试。
2. 更新 `src/types/database.ts` 的手写类型和相关 `lib/api/*` 的 select 列表。
3. 改 hook / 组件；写操作成功后失效相关 query key。
4. `npm run check` → PR → 先应用迁移再合并。

**新增一张业务表**
- 开 RLS；`revoke all ... from anon`；`grant select, insert, update, delete ... to authenticated`；策略都以 `public.is_eventra_member()` 为前提；删除策略加 `OR public.is_eventra_admin()`。
- 如需所有权：owner 列命名为 `owner_id`、默认 `auth.uid()`（否则要改 `protect_eventra_ownership()` 里的 owner 列判断），并加触发器 `CREATE TRIGGER protect_ownership BEFORE INSERT OR UPDATE ON public.<表> FOR EACH ROW EXECUTE FUNCTION public.protect_eventra_ownership();`。插入时的 owner 校验只对 events/leads/assets/event_assets 生效，新表要校验需改函数。

**改搜索字段或规则**
- 字段加到 `search-contract.ts` 的对应列表（`ADVANCED_SEARCH_FIELDS`，或展示类的 `PROFILE_FIELDS`）；在 `search-research.ts` 的抽取提示和 `valueSupported` 加上下文校验；展示处有三处：`field-evidence-sheet.tsx` 的 `ROWS`、`discover-result-card.tsx` 的 `STATS`、`search-result-details.tsx` 的信息表；补 `search-evaluation.test.ts`。旧任务由 `hydrateSearchJob` 兼容。

**本地验证 UI 但不想登录生产账号**
- 做法一（推荐）：在 `src/app/share/<临时名>/page.tsx` 写一个临时页面（`/share/*` 是公开路径），用假数据渲染组件，必要时 mock `window.fetch`；验证后删除，**不要提交**。
- 做法二：`node tests/ui-fixture.mjs create <email> <password>` 用生产 service role 创建临时成员账号做真实登录测试，结束后 `node tests/ui-fixture.mjs` 删除。它会写生产库，必须先征得用户同意。

**本地跑 Discover 搜索的注意事项**
- 搜索任务的 `environment` 取自 `VERCEL_ENV` / `VERCEL_URL`，本地是 `development`。生产 cron 只认领生产环境的任务，所以本地或预览环境的搜索一旦超过 215 秒预算被重新排队，就不会再被续跑，并会以“already running”阻塞该用户的新搜索，直到在界面上取消它。

---

## 12. 测试

| 文件 | 覆盖 |
|---|---|
| `tests/atlas.test.ts` | 展会库：日期/地点显示、筛选与 URL、引用/数字/日期核对、逐项校验、严格 schema、合并规则、抓取频率、子页挑选 |
| `tests/trips.test.ts` | 出差申请：晚数/天数（跨月、跨年、夏令时）、建议日期、日期窗口、金额输入、合住分摊与额度、门票推荐、附带参会证解析、机场与搜索链接 |
| `tests/database.test.ts` | PGlite 加载基线和全部迁移：遗留表锁定、活动所有权与删除、搜索任务隔离/租约/取消/事务导入、成员 RLS 与原子删除、AI 配额并发、模板回滚与软删除、收藏隐私、管理员角色；展会库权限与历史保护、资料写入原子性、抓取租约、变更审核；出差申请全流程（字段保护、主管、超标与日期理由、按版本审批、付款人可见范围、办理、撤回/取消、跨公司隔离） |
| `tests/search-evaluation.test.ts` | 搜索评估全部规则（17 项）|
| `tests/domain.test.ts` | SSRF、线索映射、转化计数、>1000 行分页、Dashboard 筛选、安全跳转、CSV 注入、分析分组 |
| `tests/event-write.test.ts` | 活动写入白名单、过期会话、删除错误映射 |
| `tests/ics.test.ts` | 日历导出格式 |
| `tests/remediation.test.ts` | 数据库隔离、模板预览转义 |

共 79 项（2026-12-08），`npm test` 约 10–15 秒。`tests/*.mjs` 是针对**线上**的手动脚本（`production-smoke`、`search-smoke`、`crud-system-smoke`、`event-crud-smoke` 建临时记录并清理；`ui-fixture` 创建/删除临时成员账号），不进 CI，运行前须征得用户同意。没有 E2E 测试。

---

## 13. 功能现状

**已完成**：上文第 1、8 节列出的全部模块；展会库（页面、上传解析、官网抓取、变更审核、公司参与与费用）；管理员角色（数据库层）；收藏搜索结果；Discover 改版（侧栏、证据面板、精确查找、紧凑卡片 + 站内详情页）。

**需要更新（有入口但不完整）**
- 任务列表分页按钮是禁用占位；任务批量删除逐条调用、无汇总错误。
- 通知设置只存在浏览器 localStorage。
- Reports 无日期范围、筛选、导出。
- 线索状态卡只读；线索 Schedule 只打开 Google Calendar 链接。
- Discover 站内结果详情页的 Agenda & speakers 只显示“未核实”（搜索不抓取议程/演讲人）。
- 风险分析结果每次重新生成。
- 首页的营销数字（100+ Events Managed 等）是占位。
- 首页演示（`components/marketing/product-demo.tsx`）不是视频文件，是页面自己画的 40 秒产品演示：按 832×468 画好再整体缩放，像视频一样播放、暂停、跳到某一段、重播，跟随明暗主题，滚出视野自动暂停，尊重「减少动态效果」。五个场景（找展会、历年档案、导入、出差、线索）和所有示例数字在 `lib/marketing/demo-script.ts`，**全部是虚构数据**（画面右下角标注 Example data）；合计、每条线索成本等由代码算出，`tests/product-demo.test.ts` 保证数字对得上。产品界面改了之后要同步改这里的场景，否则首页演示会和产品不一致。暂停只停止换场景，场景内已经开始的入场动画会播完。

**未完成**
- 邀请邮件（成员管理界面已有，但要对方先注册）。
- 线索编辑与删除入口；活动内新增/移除线索。
- 真实发信与送达追踪、邮件通知、通知中心。
- 多工作区、OAuth/2FA。
- 任务看板/日历、任务依赖编辑、自定义任务模板、改活动日期时重排任务。
- Portfolio 的 Saved Views；保存搜索条件到服务器与定时运行；导入时合并/更新已有活动；审核分配与审核历史。
- CRM / 日历 / Slack 集成；ROI 与收入归因。
- E2E 测试；迁移差异检查进 CI；搜索任务卡死告警。

**技术债**
- 93/102 个历史活动、全部 95 条历史线索的 owner 没有登录账号（只有 admin 能删）；负责人选择器读 `users` 表，会列出非成员历史人物。
- 任务 module/reminder 编码在 description，应拆列。
- 未挂载组件：`components/ai/{lead-ai-summary,lead-qualification-badge,progress-insights-widget,risk-analysis-dashboard,task-progress-predictor}.tsx`、`components/leads/lead-score-cell.tsx`；未用的 `lib/api/lead-activities.ts`、若干 hooks（`useScoreLead`、`useGenerateContent`、`useCachedLeadScore`、`useAIUsageStats`、`useInvalidateLeads`、`useUpdateChecklistItem`、`useReorderChecklistItems`、`useUpdateCollaboratorRole`、`useArchiveTask`）。
- 基线迁移是 pg_dump 快照，曾包含过宽的授权（`follow_up_records` 已于 2026-11-09 修复）。新增或改动表时检查 `has_table_privilege('anon', ...)`，不要只看 `information_schema.role_table_grants`（只读角色看不到全部授权）。
- 遗留表 `event_assets`、`meetings` 与 `supabase/*.sql` 散落脚本。
- `summarize-lead` 等部分 AI 路由没有注入公司上下文；`discover-events/parse` 与搜索抽取不记 `ai_usage`。

---

## 14. 变更历史（最近）

| PR | 内容 |
|---|---|
| — | Discover 找得更全：规划 8–12 句搜索、展会库先行、OpenAI 追问第二轮、Perplexity 并行，候选上限 60 → 150，核验并发 8 |
| #49 | Discover 改用 OpenAI 联网搜索（`search-discovery.ts`）：拆成最多 6 句搜索同时跑，候选 16 → 60，核验并发 2 → 6；官方归属、国家、线下、话题、类型的判定放宽（见第 9 节）；默认 All Results 标签 |
| #46 | Discover 导入的活动自动进展会库（触发器 `events_link_library` → `link_event_to_library`：按搜索键、官网域名、系列名+主办方匹配；同一届已属于别的活动则不重复建）；活动页 Eventra Library 链接 / Add to Library |
| #45 | `src/types/database.ts` 改为从生产库生成（`npm run db:types`），客户端暂未切到带类型的泛型 |
| #44 | 公司资料改为每家公司一份共享（`company_intelligence.organization_id`）；线索评分改用公司资料，不再用内置的假资料；资料接口只写白名单字段 |
| #43 | 官网和上传资料自动提取官方酒店（`edition_hotels`），抓取先读住宿页；定时抓取记录 AI 用量（`ai_usage.user_id` 可为空） |
| #41 | 出差申请：组织与差旅政策、官方酒店、申请 / 审批 / 办理流程与页面（迁移 20261208010000 已应用到生产库）|
| #39 | 展会库改名 Eventra Library，页面地址 `/library`（`/atlas` 永久跳转）|
| #36–#38、#40 | 上传资料与当前展会不符时警告；抓取不再重复提出已驳回的变更；R0 小修（管理员删文件、参展方预算分类、AI 估算标注）|
| #35 | 展会库：数据表、页面、上传资料解析、官网定时抓取与变更审核、种子数据导入（迁移 20261207010000–050000 已应用到生产库） |
| #31 | 锁定遗留表 `follow_up_records`（开启 RLS、收回公开权限）|
| #30 | Discover 紧凑结果卡片、原地展开详情、站内活动详情页 |
| #29 | 管理员角色（`eventra_members.role`、`is_eventra_admin`、全部所有权例外）|
| #28 | 依赖安全更新（Next 16.4.3 等）|
| #27 | Discover 改版：左侧栏导航、证据面板、精确查找、地区筛选、封面图、统计字段、收藏 |
| #26 | 修复活动编辑保存、模板编辑保存、Windows CSV 上传；任务删除入口 |
| #25 | 全系统审计修复（登录回跳、事件/任务/线索/模板/文件流程）|
| #24 | Dashboard 只显示 Sponsor/Exhibit/Attend 并按参与方式着色 |
| #22–#23 | 活动日历与 .ics 导出；Portfolio 改版 |
| #19–#20 | 数据库隔离、审计流程修复、创建时所有权 |
| #7–#14 | 可靠的活动搜索（证据、持久任务、显式导入）及其 UI |

## 15. 其他文档

- `docs/reliable-event-search.md`：搜索设计说明。
- `docs/DATABASE_CONNECTIONS.md`、`docs/DATABASE_SYSTEM_AUDIT_2026-09-27_ZH.md`：数据库连接与增删改审计。
- `docs/REMEDIATION_2026-09-18.md`：全项目审计后的修复记录。
- 以下文档只在原开发者本地存在、未入库（含内部运营细节，仓库公开）：`docs/PROJECT_AUDIT_2026-09-18_ZH.md`（全项目审计）、`docs/FIGMA_REDESIGN_TASK_UPDATED_ZH.md` 与 `docs/FIGMA_REDESIGN_AUDIT_ZH.md`（设计任务书与路由/字段规格）。
- `docs/workspace-page-coverage.md`、`docs/figma-ui-implementation.md`。
- `README.md`：简要说明与团队访问规则。
