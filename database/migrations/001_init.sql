-- 访客通 v3.0 初始建表脚本（MySQL 8.4）
-- 共享库 + tenant_id 行级隔离；字符集 utf8mb4
SET NAMES utf8mb4;

CREATE DATABASE IF NOT EXISTS visitorlink DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE visitorlink;

CREATE TABLE tenant (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name          VARCHAR(100) NOT NULL,
  short_name    VARCHAR(50),
  code          VARCHAR(32) NOT NULL UNIQUE,
  domain        VARCHAR(128),
  wx_appid      VARCHAR(64),
  logo_url      VARCHAR(255),
  brand_color   VARCHAR(16) DEFAULT '#14B8A6',
  welcome_text  VARCHAR(255),
  plan_id       BIGINT UNSIGNED,
  status        TINYINT DEFAULT 1,
  expire_at     DATETIME(3),
  created_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE channel_credential (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  channel_type  VARCHAR(20) NOT NULL,
  corp_id       VARCHAR(128),
  app_key       VARCHAR(128),
  app_secret_enc VARCHAR(512),
  agent_id      VARCHAR(64),
  approval_enabled TINYINT DEFAULT 0,
  enabled       TINYINT DEFAULT 1,
  UNIQUE KEY uk_tenant_channel (tenant_id, channel_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE entry_code (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  code_type     TINYINT NOT NULL,
  scene_id      VARCHAR(64) DEFAULT 'default',
  scene_name    VARCHAR(64),
  secret        VARCHAR(64) NOT NULL,
  status        TINYINT DEFAULT 1,
  scan_count    INT DEFAULT 0,
  reset_at      DATETIME(3),
  UNIQUE KEY uk_tenant_type_scene (tenant_id, code_type, scene_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE person (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  name          VARCHAR(64) NOT NULL,
  phone         VARCHAR(20),
  id_no_enc     VARCHAR(256),
  id_type       TINYINT DEFAULT 1,
  face_id       VARCHAR(128),
  role          TINYINT NOT NULL,
  channel_uid   VARCHAR(128),
  is_minor      TINYINT DEFAULT 0,
  guardian_id   BIGINT UNSIGNED,
  status        TINYINT DEFAULT 1,
  created_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_tenant_phone (tenant_id, phone),
  KEY idx_tenant_channel (tenant_id, channel_uid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE area (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  name          VARCHAR(64) NOT NULL,
  parent_id     BIGINT UNSIGNED,
  secret_level  TINYINT DEFAULT 0,
  enabled       TINYINT DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE invitation (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  code          VARCHAR(32) UNIQUE NOT NULL,
  dedicated_secret VARCHAR(64),
  source        TINYINT DEFAULT 1,
  scene_id      VARCHAR(64),
  inviter_id    BIGINT UNSIGNED,
  visitor_id    BIGINT UNSIGNED,
  visitor_name  VARCHAR(64) NOT NULL,
  visitor_phone VARCHAR(20) NOT NULL,
  is_minor      TINYINT DEFAULT 0,
  guardian_id   BIGINT UNSIGNED,
  guardian_name VARCHAR(64),
  guardian_relation VARCHAR(32),
  area_id       BIGINT UNSIGNED,
  reason        VARCHAR(255),
  start_time    DATETIME(3) NOT NULL,
  end_time      DATETIME(3) NOT NULL,
  need_approval TINYINT DEFAULT 1,
  is_special    TINYINT DEFAULT 0,
  status        TINYINT NOT NULL,
  created_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_status_time (tenant_id, status, start_time, end_time),
  KEY idx_initer (tenant_id, inviter_id, created_at),
  KEY idx_source_scene (tenant_id, source, scene_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE approval (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  invitation_id BIGINT UNSIGNED NOT NULL,
  level         TINYINT NOT NULL,
  approver_id   BIGINT UNSIGNED NOT NULL,
  channel_type  VARCHAR(20),
  external_id   VARCHAR(128),
  result        TINYINT,
  comment       VARCHAR(255),
  created_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  updated_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_external (tenant_id, channel_type, external_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE pass_token (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  token         VARCHAR(128) UNIQUE NOT NULL,
  digital_code  VARCHAR(6),
  invitation_id BIGINT UNSIGNED NOT NULL,
  person_id     BIGINT UNSIGNED NOT NULL,
  type          TINYINT DEFAULT 1,
  expire_at     DATETIME(3) NOT NULL,
  used_at       DATETIME(3),
  status        TINYINT DEFAULT 1,
  created_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_exp (tenant_id, expire_at),
  KEY idx_digital (tenant_id, digital_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE access_log (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  person_id     BIGINT UNSIGNED,
  invitation_id BIGINT UNSIGNED,
  device_id     VARCHAR(64),
  direction     TINYINT,
  method        TINYINT,
  result        TINYINT,
  reason        VARCHAR(128),
  created_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_log_time (tenant_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE rule (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  scope         VARCHAR(32),
  target_id     BIGINT UNSIGNED,
  max_count     TINYINT DEFAULT 10,
  max_days      TINYINT DEFAULT 7,
  need_approval TINYINT DEFAULT 1,
  self_register_enabled TINYINT DEFAULT 1,
  self_register_need_approval TINYINT DEFAULT 1,
  special_area_ids JSON,
  enabled       TINYINT DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE device (
  id            VARCHAR(64) PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  name          VARCHAR(64),
  area_id       BIGINT UNSIGNED,
  type          TINYINT,
  status        TINYINT,
  last_heartbeat DATETIME(3),
  KEY idx_tenant_device (tenant_id, area_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE blacklist (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  person_id     BIGINT UNSIGNED,
  phone_hash    VARCHAR(128),
  reason        VARCHAR(255),
  created_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_tenant_blacklist (tenant_id, person_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE operation_log (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  actor_id      BIGINT UNSIGNED,
  action        VARCHAR(64),
  target        VARCHAR(128),
  detail        JSON,
  created_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_tenant_op (tenant_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE notification_template (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  channel_type  VARCHAR(20),
  code          VARCHAR(64),
  content       VARCHAR(1000),
  enabled       TINYINT DEFAULT 1,
  UNIQUE KEY uk_tenant_tpl (tenant_id, channel_type, code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE open_api_credential (
  id            BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  tenant_id     BIGINT UNSIGNED NOT NULL,
  app_key       VARCHAR(64) NOT NULL,
  app_secret_hash VARCHAR(256) NOT NULL,
  enabled       TINYINT DEFAULT 1,
  created_at    DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uk_app_key (app_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
