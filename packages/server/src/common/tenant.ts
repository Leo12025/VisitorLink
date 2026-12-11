import { AsyncLocalStorage } from 'async_hooks';

export interface TenantCtx { tenantId: number; userId?: number; role?: number; channel?: string; }

const storage = new AsyncLocalStorage<TenantCtx>();

export const tenantStorage = storage;
export function currentTenant(): TenantCtx {
  const ctx = storage.getStore();
  if (!ctx) throw new Error('租户上下文缺失');
  return ctx;
}
export function runWithTenant<T>(ctx: TenantCtx, fn: () => Promise<T>): Promise<T> {
  return storage.run(ctx, fn);
}
