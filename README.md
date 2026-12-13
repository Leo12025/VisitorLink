# 访客通 VisitorLink v3.0

多租户校园访客治理平台。一款小程序承载访客 / 邀约 / 管理三端，网页管理平台，支持钉钉 / 企业微信按租户独立对接，固定邀约码、多 sceneId 固定访客码、单次邀约专属码、动态验证码（二维码 + 6 位数字码）。

> 完整设计与决策见 [访客通-开发文档.md](./访客通-开发文档.md)

## 界面预览

以下截图均来自本地演示环境（`shiyan` 租户），用于展示各端运行时内容。H5 四端与小程序共用同一套 API，可在浏览器直接复现；小程序页面位于 `packages/miniprogram`。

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
npm install
npm run db:migrate   # 建库建表（database/init.sql，固定 utf8mb4）
npm run db:seed      # 种子数据（平台/租户账号、学校、人员、区域、码物料与默认通知模板，仅执行一次）
npm run dev:server   # API http://localhost:3000
npm run dev:admin    # 管理后台 http://localhost:5173
npm run dev:h5       # H5 快速验证版 http://localhost:5174
```

数据库文件只有 `database/init.sql`（最终结构，可重复执行）与 `database/seed.sql`（本地演示数据，仅执行一次）。两个文件均声明 `SET NAMES utf8mb4`，应用连接池也固定使用 `utf8mb4`。

H5 版与小程序共用全部 API，浏览器直接打开即可验证功能（含独立的核验终端页 `#/verify`），无需微信开发者工具。

启用 Redis（可选）：

```bash
REDIS_ENABLED=true REDIS_URL=redis://127.0.0.1:6379 npm run dev:server
```

小程序：用微信开发者工具打开 `packages/miniprogram`，在 `app.js` 中把 `baseUrl` 改为可访问的 API 地址。

## 演示账号

| 学校 | 编码 | 管理手机号 | 密码 |
| --- | --- | --- | --- |
| 实验小学 | `shiyan` | 13800000001 | `Admin@123456` |
| 第三初级中学 | `sanzHong` | 13900000001 | `Admin@123456` |

员工：`shiyan` / `13800000002` / `Teacher@123456`（登录页切换「员工登录」）；平台管理员：`admin` / `VisitorLink@2026!`（登录页切换「平台管理员」）

### 管理台身份与范围

管理后台登录页提供三个独立入口，会话与菜单完全隔离：

- **员工**：轻量工作台，仅发起、查看、撤销本人邀约，查看专属码与审批状态；不提供审批及全校数据菜单。
- **租户管理员**：本校范围内管理邀约与自助登记（含代发邀约）、审批、通行台账、人员管理、租户品牌、码物料、渠道对接、规则配置、黑名单、通知模板、开放接口密钥与本校操作审计；不可审批自己发起的邀约。
- **平台管理员**：全局范围内仅管理租户（学校）的创建与启停，以及跨租户审计；不进入任何学校的访客业务数据界面。

登录页以「员工登录 / 租户管理员登录」为两个主切换，学校编码支持手动输入或可搜索下拉选择，平台管理员保留小字入口。链接带 `?tenantCode=shiyan`（也兼容 `tenant`、`school`、`code`）时自动切到租户管理员、回填学校编码、展示该租户的 Logo/品牌色/欢迎语，并隐藏平台管理员入口以呈现学校专属界面；切到员工登录后学校编码同样保留。

> 生产环境必须设置 `JWT_SECRET` 与 `PLATFORM_ADMIN_PASSWORD`，否则服务拒绝启动。渠道凭据在管理后台「渠道对接」按租户配置，未配置时自动使用桩模式；配置钉钉需 `appKey/appSecret`，配置企微需 `corpId/appSecret`，审批待办另需流程编码/模板 ID。开放接口密钥在「开放接口」创建，明文仅创建或重置时显示一次。

## 核心流程

1. 登录 → 创建邀约（或访客自助登记，未成年人由监护人协助填写）
2. 生成单次邀约专属码（scene 扫码直达）
3. 审批（站内或钉钉/企微待办，回调幂等）
4. 访客领取动态凭证（二维码 + 6 位数字码，60 秒刷新）
5. 门岗核验（二维码/数字码双通道，服务端判定人、时、地、码）
6. 签离归档并提交服务评价，台账留痕

## 冒烟测试

```bash
node scripts/smoke.js             # 功能冒烟（49 项）
node scripts/security-test.js     # 安全回归（22 项，覆盖匿名建租户/伪造JWT/无密码登录/伪造回调/越权等）
node scripts/operations-test.js   # 第三阶段运营/开放接口回归
```

覆盖：三类登录、租户选项列表与搜索、租户品牌配置读取/更新/公开同步、种子中文编码、租户隔离、人员新增/改角色/启停/重置密码、员工发起邀约、管理员代发邀约与自审回避、专属码生成与解析、审批、双通道核验、未成年人监护人协助与确认、特殊申请升级、扫码计数、签离评价、码物料、看板、黑名单、通知模板、渠道连通性、开放接口签名与防重放、操作审计。

## 目录

```
database/init.sql                  MySQL 8.4 最终结构（全新环境执行）
database/seed.sql                  种子数据（全新环境执行一次）
packages/server                    NestJS 后端
packages/admin                     Vue3 + Element Plus 管理平台
packages/h5                        Vue3 H5 快速验证版（访客/邀约/管理 + 独立核验终端）
packages/miniprogram               微信小程序（三端，后续正式审核发布）
scripts/smoke.js                   冒烟测试
scripts/security-test.js           安全回归
scripts/operations-test.js         第三阶段运营回归
```

## 说明

- 共享库 + `tenant_id` 行级隔离：`db.query/execute` 强制要求 SQL 含 `:tenantId`，由 TenantContext 自动注入，前端传参不可覆盖；平台级操作走独立的 `platformQuery`。
- 全局字体采用 MiSans：Web 管理台与 H5 通过小米官方 HyperOS CDN 加载可变字体 `MiSans VF`，小程序优先使用系统 MiSans；字体版权归小米，软件内保留「字体：MiSans · Xiaomi」署名。
- 凭证存储通过 `PassStore` 抽象切换 Redis / MySQL，两种模式核验行为一致。
- 渠道网关 `ChannelGateway` 已抽象钉钉 / 企微 / 小程序，并实现真实 access_token、免登、消息与审批待办 HTTP 客户端；未配置真实凭据时自动回落可识别的 Stub，便于本地跑通。
- 开放接口独立于租户 JWT，使用 AppKey + HMAC-SHA256 签名、时间戳与 nonce 防重放；密钥明文只展示一次，调用与配置变更均写入操作审计。
- 闸机 / 门禁与人脸仅预留接口与数据结构，本期人工核验放行。独立核验终端页（`packages/h5` 的 `#/verify`）支持 6 位数字码输入与摄像头扫码二维码，核验结果大屏展示并带声音提示，可部署到门岗一体机或平板浏览器。摄像头扫码需在 HTTPS 或 localhost 环境。
