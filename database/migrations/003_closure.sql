-- 访客通 v3.0 核心闭环迁移（幂等）
SET NAMES utf8mb4;
USE visitorlink;

-- 监护人确认状态：0无需 1待确认 2已确认
SET @has_guardian_status := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'visitorlink' AND TABLE_NAME = 'invitation' AND COLUMN_NAME = 'guardian_status');
SET @sql := IF(@has_guardian_status = 0,
  'ALTER TABLE invitation ADD COLUMN guardian_status TINYINT DEFAULT 0 AFTER guardian_relation', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 监护人确认令牌（短信验证码桩）
SET @has_guardian_token := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'visitorlink' AND TABLE_NAME = 'invitation' AND COLUMN_NAME = 'guardian_token');
SET @sql := IF(@has_guardian_token = 0,
  'ALTER TABLE invitation ADD COLUMN guardian_token VARCHAR(16) NULL AFTER guardian_status', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 评价表
CREATE TABLE IF NOT EXISTS feedback (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  invitation_id BIGINT UNSIGNED NOT NULL,
  person_id     BIGINT UNSIGNED,
  score         TINYINT NOT NULL,
  comment       VARCHAR(500),
  created_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_tenant_inv (tenant_id, invitation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
