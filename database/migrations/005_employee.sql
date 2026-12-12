-- 访客通 v3.0 员工网页轻量端迁移（幂等）
SET NAMES utf8mb4;
USE visitorlink;

-- 教职工网页登录密码：Teacher@123456（本地演示；生产由租户管理员重置）
UPDATE person
SET password_hash = '$2a$10$ho6QpYQ4/gfJervDju5qEe8g.zdb/pTTh8jHcCGKnZe3mfbho.UoS'
WHERE role = 1 AND status = 1 AND (password_hash IS NULL OR password_hash = '');
