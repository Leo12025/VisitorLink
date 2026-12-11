import * as crypto from 'crypto';

export function hmac(secret: string, data: string): string {
  return crypto.createHmac('sha256', secret).update(data).digest('hex').slice(0, 16);
}

/** 完整 HMAC-SHA256，开放接口鉴权与手机号哈希使用 */
export function hmacHex(secret: string, data: string): string {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

export function sha256Hex(data: string | Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function encodeScene(payload: string, secret: string): string {
  const sig = hmac(secret, payload);
  return Buffer.from(`${payload}:${sig}`).toString('base64url');
}

export function decodeScene(scene: string, secret: string): string[] {
  const raw = Buffer.from(scene, 'base64url').toString('utf8');
  const parts = raw.split(':');
  const sig = parts.pop();
  const payload = parts.join(':');
  if (!sig || hmac(secret, payload) !== sig) throw new Error('scene 签名无效');
  return parts;
}

export function randomSecret(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function randomToken(): string {
  return crypto.randomBytes(16).toString('hex');
}

export function digitalCode(): string {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

export function encrypt(text: string, key: string): string {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', crypto.createHash('sha256').update(key).digest(), iv);
  const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}:${enc.toString('hex')}`;
}

export function decrypt(payload: string, key: string): string {
  const [ivHex, encHex] = String(payload || '').split(':');
  if (!ivHex || !encHex) return '';
  const decipher = crypto.createDecipheriv('aes-256-cbc', crypto.createHash('sha256').update(key).digest(), Buffer.from(ivHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]).toString('utf8');
}
