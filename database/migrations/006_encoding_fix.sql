-- 访客通 v3.0 编码修复迁移（幂等，可重复执行）
-- 修复历史初始化脚本在 GBK 客户端下导入造成的中文乱码。
SET NAMES utf8mb4;
USE visitorlink;

UPDATE tenant
SET name = CASE id
      WHEN 1 THEN '实验小学'
      WHEN 2 THEN '第三初级中学'
    END,
    short_name = CASE id
      WHEN 1 THEN '实验小学'
      WHEN 2 THEN '三中'
    END,
    welcome_text = CASE id
      WHEN 1 THEN '欢迎来到实验小学，请配合门岗核验'
      WHEN 2 THEN '欢迎来到第三初级中学'
    END
WHERE id IN (1, 2);

UPDATE person
SET name = CASE id
      WHEN 1 THEN '李明'
      WHEN 2 THEN '王老师'
      WHEN 3 THEN '张门岗'
      WHEN 10 THEN '赵主任'
      WHEN 11 THEN '陈老师'
    END
WHERE id IN (1, 2, 3, 10, 11);

UPDATE area
SET name = CASE id
      WHEN 1 THEN '教学楼A'
      WHEN 2 THEN '行政楼'
      WHEN 3 THEN '教学楼B'
    END
WHERE id IN (1, 2, 3);

UPDATE entry_code
SET scene_name = CASE scene_id
      WHEN 'default' THEN '教职工邀约入口'
      WHEN 'gate' THEN '校门登记'
      WHEN 'reception' THEN '接待台登记'
    END
WHERE tenant_id IN (1, 2)
  AND scene_id IN ('default', 'gate', 'reception');

UPDATE device
SET name = CASE id
      WHEN 'MINI-GATE-01' THEN '小程序核验端'
      WHEN 'MINI-GATE-02' THEN '小程序核验端'
      WHEN 'WEB-VERIFY-01' THEN '网页核验终端'
      WHEN 'WEB-VERIFY-02' THEN '网页核验终端'
    END
WHERE id IN ('MINI-GATE-01', 'MINI-GATE-02', 'WEB-VERIFY-01', 'WEB-VERIFY-02');

UPDATE notification_template
SET content = CASE code
      WHEN 'invitation_created' THEN '您有一条新的访客邀约：{{visitorName}}，事由 {{reason}}，时间 {{startTime}} ~ {{endTime}}。'
      WHEN 'approval_result' THEN '您的访客邀约（{{visitorName}}）审批结果：{{result}}。'
      WHEN 'guardian_required' THEN '{{guardianName}} 您好，{{visitorName}} 的访客登记需要您确认，验证码 {{code}}。'
      WHEN 'guardian_confirmed' THEN '{{guardianName}} 您好，{{visitorName}} 的访客登记已确认。'
      WHEN 'checkout_done' THEN '{{visitorName}} 已完成签离，感谢配合。'
    END
WHERE tenant_id IN (1, 2)
  AND channel_type = 'all'
  AND code IN ('invitation_created', 'approval_result', 'guardian_required', 'guardian_confirmed', 'checkout_done');
