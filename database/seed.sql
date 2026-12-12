-- 访客通 v3.0 种子数据（本地开发，全新环境执行一次）
SET NAMES utf8mb4;
USE visitorlink;

-- 平台管理员：admin / VisitorLink@2026!
INSERT INTO sys_admin (id, username, password_hash, status) VALUES
 (1, 'admin', '$2a$10$BwCh1uQuxdD5Q/WH8prSye9YxI7MlrqO2cCH8sHhO6Xf1MZZxdVnu', 1);

INSERT INTO tenant (id, name, short_name, code, logo_url, brand_color, welcome_text, status)
VALUES (1, '实验小学', '实验小学', 'shiyan', '/tenant-logos/shiyan.svg', '#14B8A6', '欢迎来到实验小学，请配合门岗核验', 1),
       (2, '第三初级中学', '三中', 'sanzHong', '/tenant-logos/sanzhong.svg', '#2563EB', '欢迎来到第三初级中学', 1);

INSERT INTO rule (tenant_id, scope, max_count, max_days, need_approval, self_register_enabled, self_register_need_approval, special_area_ids)
VALUES (1, 'tenant', 10, 7, 1, 1, 1, '[]'),
       (2, 'tenant', 10, 7, 1, 1, 1, '[]');

-- 租户管理员/门岗：Admin@123456；教职工：Teacher@123456
INSERT INTO person (id, tenant_id, name, phone, password_hash, role, channel_uid, status) VALUES
 (1, 1, '李明', '13800000001', '$2a$10$GxAejYnTrCLz8FRS5iOiEuzzgex/4YkIXY18SG1IErP5WWwrzGw/O', 3, NULL, 1),
 (2, 1, '王老师', '13800000002', '$2a$10$ho6QpYQ4/gfJervDju5qEe8g.zdb/pTTh8jHcCGKnZe3mfbho.UoS', 1, 'teacher_wang', 1),
 (3, 1, '张门岗', '13800000003', '$2a$10$GxAejYnTrCLz8FRS5iOiEuzzgex/4YkIXY18SG1IErP5WWwrzGw/O', 4, NULL, 1),
 (10, 2, '赵主任', '13900000001', '$2a$10$GxAejYnTrCLz8FRS5iOiEuzzgex/4YkIXY18SG1IErP5WWwrzGw/O', 3, NULL, 1),
 (11, 2, '陈老师', '13900000002', '$2a$10$ho6QpYQ4/gfJervDju5qEe8g.zdb/pTTh8jHcCGKnZe3mfbho.UoS', 1, 'teacher_chen', 1);

INSERT INTO area (id, tenant_id, name, parent_id, secret_level, enabled) VALUES
 (1, 1, '教学楼A', NULL, 0, 1),
 (2, 1, '行政楼', NULL, 1, 1),
 (3, 2, '教学楼B', NULL, 0, 1);

INSERT INTO entry_code (tenant_id, code_type, scene_id, scene_name, secret, status) VALUES
 (1, 1, 'default', '教职工邀约入口', 'invite-secret-shiyan-001', 1),
 (1, 2, 'gate', '校门登记', 'visitor-secret-shiyan-gate-001', 1),
 (1, 2, 'reception', '接待台登记', 'visitor-secret-shiyan-reception-001', 1),
 (2, 1, 'default', '教职工邀约入口', 'invite-secret-sanhong-001', 1),
 (2, 2, 'gate', '校门登记', 'visitor-secret-sanhong-gate-001', 1);

INSERT INTO device (id, tenant_id, name, area_id, type, status) VALUES
 ('MINI-GATE-01', 1, '小程序核验端', 1, 4, 1),
 ('WEB-VERIFY-01', 1, '网页核验终端', 1, 4, 1),
 ('MINI-GATE-02', 2, '小程序核验端', 3, 4, 1),
 ('WEB-VERIFY-02', 2, '网页核验终端', 3, 4, 1);

-- 默认通知模板：每个租户一份，channel_type=具体渠道优先于 all
INSERT INTO notification_template (tenant_id, channel_type, code, content, enabled) VALUES
 (1, 'all', 'invitation_created', '您有一条新的访客邀约：{{visitorName}}，事由 {{reason}}，时间 {{startTime}} ~ {{endTime}}。', 1),
 (1, 'all', 'approval_result', '您的访客邀约（{{visitorName}}）审批结果：{{result}}。', 1),
 (1, 'all', 'guardian_required', '{{guardianName}} 您好，{{visitorName}} 的访客登记需要您确认，验证码 {{code}}。', 1),
 (1, 'all', 'guardian_confirmed', '{{guardianName}} 您好，{{visitorName}} 的访客登记已确认。', 1),
 (1, 'all', 'checkout_done', '{{visitorName}} 已完成签离，感谢配合。', 1),
 (2, 'all', 'invitation_created', '您有一条新的访客邀约：{{visitorName}}，事由 {{reason}}，时间 {{startTime}} ~ {{endTime}}。', 1),
 (2, 'all', 'approval_result', '您的访客邀约（{{visitorName}}）审批结果：{{result}}。', 1),
 (2, 'all', 'guardian_required', '{{guardianName}} 您好，{{visitorName}} 的访客登记需要您确认，验证码 {{code}}。', 1),
 (2, 'all', 'guardian_confirmed', '{{guardianName}} 您好，{{visitorName}} 的访客登记已确认。', 1),
 (2, 'all', 'checkout_done', '{{visitorName}} 已完成签离，感谢配合。', 1);
