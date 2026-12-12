-- 访客通 v3.0 种子数据（本地开发）
SET NAMES utf8mb4;
USE visitorlink;

INSERT INTO tenant (id, name, short_name, code, logo_url, brand_color, welcome_text, status)
VALUES (1, '实验小学', '实验小学', 'shiyan', '/tenant-logos/shiyan.svg', '#14B8A6', '欢迎来到实验小学，请配合门岗核验', 1),
       (2, '第三初级中学', '三中', 'sanzHong', '/tenant-logos/sanzhong.svg', '#2563EB', '欢迎来到第三初级中学', 1);

INSERT INTO rule (tenant_id, scope, max_count, max_days, need_approval, self_register_enabled, self_register_need_approval, special_area_ids)
VALUES (1, 'tenant', 10, 7, 1, 1, 1, '[]'),
       (2, 'tenant', 10, 7, 1, 1, 1, '[]');

INSERT INTO person (id, tenant_id, name, phone, role, channel_uid, status) VALUES
 (1, 1, '李明', '13800000001', 3, NULL, 1),   -- 租户管理员
 (2, 1, '王老师', '13800000002', 1, 'teacher_wang', 1), -- 教职工
 (3, 1, '张门岗', '13800000003', 4, NULL, 1), -- 门岗
 (10, 2, '赵主任', '13900000001', 3, NULL, 1),
 (11, 2, '陈老师', '13900000002', 1, 'teacher_chen', 1);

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
