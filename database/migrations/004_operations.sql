-- 访客通 v3.0 第三阶段运营迁移（幂等，可重复执行）
SET NAMES utf8mb4;
USE visitorlink;

DROP PROCEDURE IF EXISTS vl_add_col;
DELIMITER //
CREATE PROCEDURE vl_add_col(IN p_table VARCHAR(64), IN p_column VARCHAR(64), IN p_definition VARCHAR(255))
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = 'visitorlink' AND TABLE_NAME = p_table AND COLUMN_NAME = p_column
  ) THEN
    SET @vl_sql = CONCAT('ALTER TABLE `', p_table, '` ADD COLUMN `', p_column, '` ', p_definition);
    PREPARE vl_stmt FROM @vl_sql;
    EXECUTE vl_stmt;
    DEALLOCATE PREPARE vl_stmt;
  END IF;
END//
DELIMITER ;

CALL vl_add_col('channel_credential', 'notify_enabled', 'TINYINT DEFAULT 1 AFTER approval_enabled');
CALL vl_add_col('channel_credential', 'approval_process_code', 'VARCHAR(128) NULL AFTER agent_id');
CALL vl_add_col('channel_credential', 'approval_template_id', 'VARCHAR(128) NULL AFTER approval_process_code');
CALL vl_add_col('open_api_credential', 'app_secret_enc', 'VARCHAR(512) NULL AFTER app_secret_hash');
CALL vl_add_col('open_api_credential', 'last_used_at', 'DATETIME(3) NULL AFTER enabled');
DROP PROCEDURE IF EXISTS vl_add_col;

-- 黑名单手机号索引（按 person_id 的索引已在 001_init.sql）
SET @vl_has_idx := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = 'visitorlink' AND TABLE_NAME = 'blacklist' AND INDEX_NAME = 'idx_tenant_phone_hash'
);
SET @vl_sql := IF(@vl_has_idx = 0,
  'CREATE INDEX idx_tenant_phone_hash ON blacklist (tenant_id, phone_hash)', 'SELECT 1');
PREPARE vl_stmt FROM @vl_sql;
EXECUTE vl_stmt;
DEALLOCATE PREPARE vl_stmt;

-- 默认通知模板：每个租户一份，可按需按渠道覆盖（channel_type=具体渠道 优先于 all）
INSERT INTO notification_template (tenant_id, channel_type, code, content, enabled)
SELECT t.id, 'all', 'invitation_created',
       '您有一条新的访客邀约：{{visitorName}}，事由 {{reason}}，时间 {{startTime}} ~ {{endTime}}。', 1
FROM tenant t
WHERE NOT EXISTS (
  SELECT 1 FROM notification_template n
  WHERE n.tenant_id = t.id AND n.channel_type = 'all' AND n.code = 'invitation_created'
);

INSERT INTO notification_template (tenant_id, channel_type, code, content, enabled)
SELECT t.id, 'all', 'approval_result',
       '您的访客邀约（{{visitorName}}）审批结果：{{result}}。', 1
FROM tenant t
WHERE NOT EXISTS (
  SELECT 1 FROM notification_template n
  WHERE n.tenant_id = t.id AND n.channel_type = 'all' AND n.code = 'approval_result'
);

INSERT INTO notification_template (tenant_id, channel_type, code, content, enabled)
SELECT t.id, 'all', 'guardian_required',
       '{{guardianName}} 您好，{{visitorName}} 的访客登记需要您确认，验证码 {{code}}。', 1
FROM tenant t
WHERE NOT EXISTS (
  SELECT 1 FROM notification_template n
  WHERE n.tenant_id = t.id AND n.channel_type = 'all' AND n.code = 'guardian_required'
);

INSERT INTO notification_template (tenant_id, channel_type, code, content, enabled)
SELECT t.id, 'all', 'guardian_confirmed',
       '{{guardianName}} 您好，{{visitorName}} 的访客登记已确认。', 1
FROM tenant t
WHERE NOT EXISTS (
  SELECT 1 FROM notification_template n
  WHERE n.tenant_id = t.id AND n.channel_type = 'all' AND n.code = 'guardian_confirmed'
);

INSERT INTO notification_template (tenant_id, channel_type, code, content, enabled)
SELECT t.id, 'all', 'checkout_done',
       '{{visitorName}} 已完成签离，感谢配合。', 1
FROM tenant t
WHERE NOT EXISTS (
  SELECT 1 FROM notification_template n
  WHERE n.tenant_id = t.id AND n.channel_type = 'all' AND n.code = 'checkout_done'
);
