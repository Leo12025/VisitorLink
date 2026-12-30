/** MySQL DATETIME 在 mysql2 配置 timezone=+08:00 时返回 Date 对象，兼容字符串与 Date */
export function dbTimeToMs(value: any): number {
  if (value instanceof Date) return value.getTime();
  const s = String(value || '').trim();
  if (!s) return NaN;
  if (/[+-]\d{2}:?\d{2}$/.test(s) || /Z$/i.test(s)) return new Date(s).getTime();
  return new Date(s.replace(' ', 'T') + '+08:00').getTime();
}
