/**
 * Fields that must never leave the server, whatever query loaded them.
 *
 * Many queries include a related `user` row whole (`include: { user: true }`),
 * and that row carries the password hash, the refresh-token hash and the push
 * token. A passenger's ride came back with the driver's hashes in it. The
 * server still reads these fields; this only cuts them from what is sent.
 */
const SECRET_KEYS = new Set(['password', 'refreshTokenHash', 'pushToken']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function stripSecrets<T>(value: T, seen = new WeakSet<object>()): T {
  if (Array.isArray(value)) {
    if (seen.has(value)) return value;
    seen.add(value);
    return value.map((item) => stripSecrets(item, seen)) as unknown as T;
  }
  // Dates, Prisma Decimals, Buffers and class instances serialise themselves
  // and hold no user rows, so they pass through untouched.
  if (!isPlainObject(value)) {
    return value;
  }
  if (seen.has(value)) return value;
  seen.add(value);
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_KEYS.has(key)) continue;
    out[key] = stripSecrets(child, seen);
  }
  return out as T;
}
