import { db } from './db';
import { config } from '../config';
import { encrypt, decrypt, hmacHex } from './crypto';
import { bizError } from './response';

export interface SmsSettings {
  provider: 'stub' | 'http';
  enabled: boolean;
  endpoint: string;
  appKey: string;
  appSecret: string;
  signName: string;
  templateCode: string;
  cooldownSec: number;
  maxPerWindow: number;
  windowMinutes: number;
}

const CONFIG_KEY = 'sms';

function defaults(): SmsSettings {
  return { ...config.sms, provider: config.sms.provider === 'http' ? 'http' : 'stub' };
}

export async function getSmsSettings(): Promise<SmsSettings> {
  const rows: any[] = await db.platformQuery('SELECT config_json FROM platform_config WHERE config_key = ?', [CONFIG_KEY]);
  const saved = rows[0]?.config_json || {};
  const merged: SmsSettings = { ...defaults(), ...saved };
  if (saved.appSecretEnc) {
    merged.appSecret = decrypt(saved.appSecretEnc, config.jwtSecret);
  }
  return merged;
}

/** 对外展示配置：密钥不明文返回，仅标记是否已配置 */
export async function publicSmsSettings() {
  const s = await getSmsSettings();
  return {
    provider: s.provider, enabled: s.enabled, endpoint: s.endpoint, appKey: s.appKey,
    signName: s.signName, templateCode: s.templateCode,
    cooldownSec: s.cooldownSec, maxPerWindow: s.maxPerWindow, windowMinutes: s.windowMinutes,
    appSecret: '', hasSecret: !!s.appSecret,
  };
}

export async function saveSmsSettings(body: any) {
  const provider = body.provider === 'http' ? 'http' : 'stub';
  const enabled = body.enabled === undefined ? config.sms.enabled : !!body.enabled;
  const endpoint = String(body.endpoint ?? '').trim();
  const appKey = String(body.appKey ?? '').trim();
  const signName = String(body.signName ?? config.sms.signName).trim();
  const templateCode = String(body.templateCode ?? config.sms.templateCode).trim();
  const cooldownSec = Math.max(10, Number(body.cooldownSec ?? config.sms.cooldownSec));
  const maxPerWindow = Math.max(1, Number(body.maxPerWindow ?? config.sms.maxPerWindow));
  const windowMinutes = Math.max(1, Number(body.windowMinutes ?? config.sms.windowMinutes));
  if (provider === 'http' && enabled && !/^https?:\/\//.test(endpoint)) {
    bizError('启用 HTTP 短信网关时必须配置有效的 endpoint（http/https）', 40001);
  }
  const existing = await getSmsSettings();
  const appSecret = body.appSecret ? String(body.appSecret).trim() : existing.appSecret;
  if (body.clearSecret) {
    await db.platformExecute(
      'INSERT INTO platform_config (config_key, config_json) VALUES (?, ?) ON DUPLICATE KEY UPDATE config_json = VALUES(config_json)',
      [CONFIG_KEY, JSON.stringify({ provider, enabled, endpoint, appKey, signName, templateCode, cooldownSec, maxPerWindow, windowMinutes, appSecretEnc: '' })],
    );
    return publicSmsSettings();
  }
  await db.platformExecute(
    'INSERT INTO platform_config (config_key, config_json) VALUES (?, ?) ON DUPLICATE KEY UPDATE config_json = VALUES(config_json)',
    [CONFIG_KEY, JSON.stringify({ provider, enabled, endpoint, appKey, signName, templateCode, cooldownSec, maxPerWindow, windowMinutes, appSecretEnc: appSecret ? encrypt(appSecret, config.jwtSecret) : '' })],
  );
  return publicSmsSettings();
}

/** 发送访客登录验证码：未启用或 stub 模式仅返回演示码；http 模式调用已配置网关 */
export async function sendVisitorLoginCode(phone: string, code: string): Promise<{ mode: 'stub' | 'http'; sent: boolean; demoCode?: string }> {
  const s = await getSmsSettings();
  if (!s.enabled || s.provider === 'stub' || !s.endpoint) {
    return { mode: 'stub', sent: false, demoCode: config.isProd ? undefined : code };
  }
  const payload = {
    phone, code, signName: s.signName, templateCode: s.templateCode, appKey: s.appKey,
  };
  const timestamp = String(Date.now());
  const signature = s.appSecret ? hmacHex(s.appSecret, `${timestamp}.${JSON.stringify(payload)}`) : '';
  const res = await fetch(s.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-vl-timestamp': timestamp,
      'x-vl-signature': signature,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`短信网关返回 ${res.status}`);
  return { mode: 'http', sent: true };
}
