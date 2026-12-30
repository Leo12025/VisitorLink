import * as path from 'path';
import * as dotenv from 'dotenv';

// 从根目录 .env 载入环境变量（进程已显式设置的值优先，不会被覆盖）
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const isProd = process.env.NODE_ENV === 'production';
const DEV_JWT_SECRET = 'visitorlink-LOCAL-DEV-ONLY-change-me-2026';

function secret(envName: string, devValue: string): string {
  const value = process.env[envName];
  if (value) return value;
  if (isProd) throw new Error(`生产环境必须设置 ${envName}`);
  console.warn(`[config] 警告：${envName} 未设置，使用本地开发专用值，切勿用于生产`);
  return devValue;
}

export const config = {
  port: Number(process.env.PORT || 3000),
  isProd,
  jwtSecret: secret('JWT_SECRET', DEV_JWT_SECRET),
  platform: {
    user: process.env.PLATFORM_ADMIN_USER || 'admin',
    // 生产必须通过 PLATFORM_ADMIN_PASSWORD 设置；开发环境给出明确提示的默认值
    password: process.env.PLATFORM_ADMIN_PASSWORD || (isProd ? (() => { throw new Error('生产环境必须设置 PLATFORM_ADMIN_PASSWORD'); })() : 'VisitorLink@2026!'),
  },
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || 'root',
    database: process.env.DB_NAME || 'visitorlink',
  },
  redisEnabled: process.env.REDIS_ENABLED === 'true',
  redisUrl: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
  publicBaseUrl: process.env.PUBLIC_BASE_URL || '',
  sms: {
    // provider: stub（本地演示，响应中返回演示码）| http（自定义短信网关）
    provider: process.env.SMS_PROVIDER || 'stub',
    enabled: process.env.SMS_ENABLED === 'true',
    endpoint: process.env.SMS_ENDPOINT || '',
    appKey: process.env.SMS_APP_KEY || '',
    appSecret: process.env.SMS_APP_SECRET || '',
    signName: process.env.SMS_SIGN_NAME || '访客通',
    templateCode: process.env.SMS_TEMPLATE_CODE || 'visitor_login_code',
    cooldownSec: Number(process.env.SMS_COOLDOWN_SEC || 60),
    maxPerWindow: Number(process.env.SMS_MAX_PER_WINDOW || 5),
    windowMinutes: Number(process.env.SMS_WINDOW_MINUTES || 10),
  },
  passTtlSec: 60,
  // 数字码防暴破：同一租户+客户端 5 次失败锁定 15 分钟
  verify: { maxFailures: 5, lockMinutes: 15 },
};
