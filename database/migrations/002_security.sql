-- 访客通 v3.0 安全加固迁移（幂等，可重复执行）
SET NAMES utf8mb4;
USE visitorlink;

-- 1. 平台管理员表（与租户账号彻底分离）
CREATE TABLE IF NOT EXISTS sys_admin (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username      VARCHAR(64) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  status        TINYINT DEFAULT 1,
  created_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 2. 租户人员密码哈希（管理员/教职工登录）
ALTER TABLE person ADD COLUMN password_hash VARCHAR(255) NULL AFTER phone;

-- 3. 专属码扫码计数（与文档 DDL 对齐）
ALTER TABLE invitation ADD COLUMN dedicated_scan_count INT DEFAULT 0 AFTER dedicated_secret;

-- 4. 数字码防暴破：失败次数与锁定时间
CREATE TABLE IF NOT EXISTS verify_attempt (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  client_key    VARCHAR(128) NOT NULL,
  fail_count    INT DEFAULT 0,
  locked_until  DATETIME(3) NULL,
  updated_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_tenant_client (tenant_id, client_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 5. 渠道回调验签密钥（按租户+渠道独立）
ALTER TABLE channel_credential ADD COLUMN callback_secret VARCHAR(128) NULL AFTER app_secret_enc;

-- 6.  guardian 手机号留痕（监护人确认闭环用）
ALTER TABLE invitation ADD COLUMN guardian_phone VARCHAR(20) NULL AFTER guardian_name;

-- 7. 修正种子数据前导空格
UPDATE person SET channel_uid = 'teacher_wang' WHERE channel_uid = ' teacher_wang';
