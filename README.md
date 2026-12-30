# 访客通 VisitorLink v3.0

多租户校园访客治理平台。当前以 **H5 页面替代小程序** 承载访客 / 邀约 / 管理 / 门岗核验四端（小程序暂缓，保留历史代码），配套网页管理平台，支持钉钉 / 企业微信按租户独立对接，固定邀约码、多 sceneId 固定访客码、单次邀约专属码、动态验证码（二维码 + 6 位数字码）。

> 完整设计与决策见 [访客通-开发文档.md](./访客通-开发文档.md)

## 界面预览

以下截图均来自本地演示环境（`shiyan` 租户），用于展示各端运行时内容。H5 四端在浏览器直接打开即可验证全部能力，是当前主推形态；`packages/miniprogram` 暂缓维护。

### 网页管理后台

| 租户管理台概览 | 审批待办 |
| --- | --- |
| <img src="./docs/screenshots/admin-dashboard.png" width="420" alt="网页管理后台概览"> | <img src="./docs/screenshots/admin-approvals.png" width="420" alt="网页管理后台审批待办"> |

### H5 快速验证版（与小程序共用 API）

| 邀约端 | 访客端 | 动态通行码 |
| --- | --- | --- |
| <img src="./docs/screenshots/h5-invite.png" width="220" alt="H5 邀约端"> | <img src="./docs/screenshots/h5-visitor.png" width="220" alt="H5 访客端"> | <img src="./docs/screenshots/h5-pass.png" width="220" alt="H5 动态通行码"> |

| 管理端 | 门岗核验终端 |
| --- | --- |
| <img src="./docs/screenshots/h5-manage.png" width="220" alt="H5 管理端"> | <img src="./docs/screenshots/h5-verify.png" width="220" alt="H5 门岗核验终端"> |

## 环境

- Node.js 22 / npm 10
- MySQL 8.4（本地演示账号 root/root）
- Redis 可选（默认关闭，走 MySQL 兜底）

## 启动

```bash
npm run init         # 一键初始化：安装依赖 + 建库建表 + 首次种子数据（可重复执行，不会重复灌种子）
npm run build        # 一键构建 server / admin / h5
npm run dev          # 一键开发启动 API(3000) + 管理台(5173) + H5(5174)，Ctrl+C 全部停止
npm run test         # 一键执行五套回归（前四套需先启动 API）
npm run check        # 一键 build + test
```

正式启动 server（先 `npm run build`，运行编译产物，强制 `NODE_ENV=production`）：

```bash
PORT=3000 JWT_SECRET=<密钥> PLATFORM_ADMIN_PASSWORD=<密码> npm run start   # 或 npm run start:server
```

`PORT`、`JWT_SECRET`、`PLATFORM_ADMIN_PASSWORD` 等配置统一走环境变量：既可直接导出进程环境变量，也可复制 `.env.example` 为根目录 `.env` 填写（进程环境变量优先于 `.env`）。正式启动时这三项必填，留 `.env` 即可直接 `npm run start`。开发单启 server 用 `npm run dev:server`；正式单启 server 用 `npm run start`。数据库初始化通过 `mysql2` 连接，同样读取 `DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME`，默认 `127.0.0.1:3306 / root / root / visitorlink`。

端口可通过环境变量修改，前端 `/api` 代理与测试目标会同步跟随 `PORT`：

```bash
PORT=3100 ADMIN_PORT=5273 H5_PORT=5274 npm run dev
```

| 变量 | 用途 | 默认值 |
| --- | --- | --- |
| `PORT` | API 服务端口（同时决定前端代理目标与测试 `BASE` 默认值） | `3000` |
| `ADMIN_PORT` | 管理台开发端口 | `5173` |
| `H5_PORT` | H5 开发端口 | `5174` |

单独启动时同样生效，例如 `PORT=3100 npm run dev:server`、`PORT=3100 ADMIN_PORT=5273 npm run dev:admin`、`PORT=3100 H5_PORT=5274 npm run dev:h5`。测试脚本也可用 `BASE=http://localhost:3100 npm run test` 指定目标地址。

也可单独运行：`npm run db:migrate`、`npm run db:seed`、`npm run dev:server`、`npm run dev:admin`、`npm run dev:h5`、`npm run build:server / build:admin / build:h5`，或直接 `node scripts/cli.js dev|build|test|db|check`。

数据库文件只有 `database/init.sql`（最终结构，可重复执行）与 `database/seed.sql`（本地演示数据，仅执行一次）。两个文件均声明 `SET NAMES utf8mb4`，应用连接池也固定使用 `utf8mb4`。

H5 为当前主推端，浏览器直接打开即可验证访客、邀约、管理、核验终端（`#/verify`）全部流程，无需微信开发者工具。小程序暂缓，保留 `packages/miniprogram` 历史代码。

启用 Redis（可选）：

```bash
REDIS_ENABLED=true REDIS_URL=redis://127.0.0.1:6379 npm run dev:server
```

## 演示账号

| 学校 | 编码 | 管理手机号 | 密码 |
| --- | --- | --- | --- |
| 实验小学 | `shiyan` | 13800000001 | `Admin@123456` |
| 第三初级中学 | `sanzHong` | 13900000001 | `Admin@123456` |

员工：`shiyan` / `13800000002` / `Teacher@123456`（登录页切换「员工登录」）；平台管理员：`admin` / `VisitorLink@2026!`（登录页切换「平台管理员」）

### 管理台身份与范围

管理后台登录页提供三个独立入口，会话与菜单完全隔离：

- **员工**：轻量工作台，默认仅发起、查看、撤销本人邀约，查看专属码与审批状态；可由租户管理员按权限点单独授予审批、核验、台账等能力，菜单与接口同步生效。
- **租户管理员**：本校范围内管理邀约与自助登记（含代发邀约）、审批、通行台账、人员与权限配置、租户品牌、码物料、渠道对接、规则配置、黑名单、通知模板、开放接口密钥与本校操作审计；不可审批自己发起的邀约。
- **平台管理员**：全局范围内管理租户（学校）开通、基本信息编辑、启停、租户管理员账号创建与密码重置，以及跨租户审计；不进入任何学校的访客业务数据界面。开通租户时自动初始化默认规则、入口码、核验设备与角色权限。

**权限模型**：7 个权限点（`invite.create` / `invite.proxy` / `invite.approve` / `pass.verify` / `log.query` / `person.manage` / `tenant.config`），支持按角色设置默认权限与按人员单独授权/收回，后端由 `PermissionGuard` 逐接口校验，替代硬编码角色判断。

**登录与访客链路**：校内员工/管理员/门岗必须使用密码登录（`employee-login` / `admin-login`）；访客通过手机号验证码免密登录（`visitor-code` + `visitor-login`），`wx-login` 仅签发访客身份，杜绝免密冒充校内账号。后台「码物料」可生成并下载静态入口二维码，扫码经 `/public/resolve-entry` 验签解析租户、sceneId 与入口类型：固定访客码（`code_type=2`，`visitor:` 签名）进入 `#/visitor/entry` 预约登记/查询；固定邀约码（`code_type=1`，`invite:` 签名）进入 `#/staff/entry` 员工扫码入口，密码登录后按 `/admin/my-permissions` 生效权限展示审批、核验、邀约等功能入口。H5 首页同样按生效权限显示菜单。门岗 `#/verify` 自动加载本校核验设备并在核验结果中展示完整预约信息。

登录页以「员工登录 / 租户管理员登录」为两个主切换，学校编码支持手动输入或可搜索下拉选择，平台管理员保留小字入口。链接带 `?tenantCode=shiyan`（也兼容 `tenant`、`school`、`code`）时自动切到租户管理员、回填学校编码、展示该租户的 Logo/品牌色/欢迎语，并隐藏平台管理员入口以呈现学校专属界面；切到员工登录后学校编码同样保留。

> 生产环境必须设置 `JWT_SECRET` 与 `PLATFORM_ADMIN_PASSWORD`，否则服务拒绝启动。渠道凭据在管理后台「渠道对接」按租户配置，未配置时自动使用桩模式；配置钉钉需 `appKey/appSecret`，配置企微需 `corpId/appSecret`，审批待办另需流程编码/模板 ID。开放接口密钥在「开放接口」创建，明文仅创建或重置时显示一次。

**短信服务配置**：平台管理员可在「短信配置」页选择 `stub`（本地演示，开发环境返回演示码）或 `http`（自定义短信网关），配置 `endpoint / appKey / appSecret / 签名 / 模板编码` 与发送频控（默认 60 秒冷却、10 分钟最多 5 条）。密钥加密存储且不回显明文；HTTP 网关接收 `POST { phone, code, signName, templateCode, appKey }`，附带 `x-vl-timestamp` 与 `x-vl-signature`（HMAC-SHA256）。也可通过环境变量预设：`SMS_PROVIDER / SMS_ENABLED / SMS_ENDPOINT / SMS_APP_KEY / SMS_APP_SECRET / SMS_SIGN_NAME / SMS_TEMPLATE_CODE / SMS_COOLDOWN_SEC / SMS_MAX_PER_WINDOW / SMS_WINDOW_MINUTES`。

## 核心流程

1. 登录 → 创建邀约（或访客自助登记，未成年人由监护人协助填写）
2. 生成单次邀约专属码（scene 扫码直达）
3. 审批（站内或钉钉/企微待办，回调幂等）
4. 访客领取动态凭证（二维码 + 6 位数字码，60 秒刷新）
5. 门岗核验（二维码/数字码双通道，服务端判定人、时、地、码）
6. 签离归档并提交服务评价，台账留痕

## 冒烟测试

```bash
npm run test                      # 一键依次执行以下五套
node scripts/smoke.js             # 功能冒烟（49 项）
node scripts/security-test.js     # 安全回归（24 项，覆盖匿名建租户/伪造JWT/无密码登录/伪造回调/越权/免密冒充等）
node scripts/operations-test.js   # 第三阶段运营/开放接口回归
node scripts/acceptance-test.js   # 五项验收能力回归 + 离线核验（43 项）
node scripts/offline-storage-test.js # H5 离线存储回归（IndexedDB 事务/迁移/隔离/回退，无需 API）
```

覆盖：三类登录、租户选项列表与搜索、租户品牌配置读取/更新/公开同步、种子中文编码、租户隔离、人员新增/改角色/启停/重置密码、员工发起邀约、管理员代发邀约与自审回避、专属码生成与解析、审批、双通道核验、未成年人监护人协助与确认、特殊申请升级、扫码计数、签离评价、码物料、看板、黑名单、通知模板、渠道连通性、开放接口签名与防重放、操作审计。

## 目录

```
database/init.sql                  MySQL 8.4 最终结构（全新环境执行）
database/seed.sql                  种子数据（全新环境执行一次）
packages/server                    NestJS 后端
packages/admin                     Vue3 + Element Plus 管理平台
packages/h5                        Vue3 H5 主推端（访客/邀约/管理 + 独立核验终端）
packages/miniprogram               微信小程序历史代码（暂缓维护）
scripts/cli.js                     一键 dev / build / test / db / check 脚本
scripts/smoke.js                   冒烟测试
scripts/security-test.js           安全回归
scripts/operations-test.js         第三阶段运营回归
scripts/acceptance-test.js         五项验收能力回归
```

## 说明

- 共享库 + `tenant_id` 行级隔离：`db.query/execute` 强制要求 SQL 含 `:tenantId`，由 TenantContext 自动注入，前端传参不可覆盖；平台级操作走独立的 `platformQuery`。
- 全局字体采用 MiSans：Web 管理台与 H5 通过小米官方 HyperOS CDN 加载可变字体 `MiSans VF`，小程序优先使用系统 MiSans；字体版权归小米，软件内保留「字体：MiSans · Xiaomi」署名。
- 凭证存储通过 `PassStore` 抽象切换 Redis / MySQL，两种模式核验行为一致。
- 静态二维码链接默认取浏览器 Origin（可通过环境变量 `PUBLIC_BASE_URL` 覆盖），便于本地联调与生产部署。
- 渠道网关 `ChannelGateway` 已抽象钉钉 / 企微 / 小程序，并实现真实 access_token、免登、消息与审批待办 HTTP 客户端；未配置真实凭据时自动回落可识别的 Stub，便于本地跑通。
- 开放接口独立于租户 JWT，使用 AppKey + HMAC-SHA256 签名、时间戳与 nonce 防重放；密钥明文只展示一次，调用与配置变更均写入操作审计。
- 闸机 / 门禁与人脸仅预留接口与数据结构，本期人工核验放行。独立核验终端页（`packages/h5` 的 `#/verify`）支持 6 位数字码输入与摄像头扫码二维码，核验结果大屏展示并带声音提示，可部署到门岗一体机或平板浏览器。摄像头扫码需在 HTTPS 或 localhost 环境。
- 断网核验（已实现）：访客在通行码页点击「获取离线码」领取 60 分钟内一次性 RSA 签名凭证（二维码 + 6 位离线数字码）；门岗 `#/verify` 联网时自动同步公钥、有效离线码索引、撤销列表与黑名单快照，断网或开启「离线核验模式」后用 Web Crypto 本地验签并校验时段/区域/黑名单/一次性消费，展示预约信息并将结果写入本地待传队列（IndexedDB 事务提交，按设备隔离，申请持久化存储；旧版 localStorage 数据启动时自动迁移，浏览器不支持 IndexedDB 时回退 localStorage）；恢复联网自动补传 `access_log` 并核销凭证，重复提交、已撤销、已过期均返回冲突告警。平台可用 `OFFLINE_PRIVATE_KEY` 指定签名私钥（缺省自动生成并加密存储于 `platform_config`）。特殊申请与涉密区域强制联网核验。
