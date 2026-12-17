export function parseIPv4(s: string): number | null {
  const m = s.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((x) => x > 255)) return null;
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}

export const intToIPv4 = (n: number) =>
  [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");

export type Cidr = { net: number; bits: number; first: number; last: number };

export function parseCidr(s: string): Cidr | null {
  const [ip, b] = s.trim().split("/");
  const n = parseIPv4(ip ?? "");
  const bits = Number(b);
  if (n === null || b === undefined || !/^\d+$/.test(b) || bits < 8 || bits > 32) return null;
  const size = 2 ** (32 - bits);
  const net = n - (n % size);
  if (net !== n) return null; // host bits set
  return { net, bits, first: net, last: net + size - 1 };
}

export const isIPv6Cidr = (s: string) => /^[0-9a-fA-F:]+:[0-9a-fA-F:]*\/\d{1,3}$/.test(s.trim());
export const isIPv6 = (s: string) => /^[0-9a-fA-F:]+:[0-9a-fA-F:]*$/.test(s.trim());

export const inCidr = (ip: number, c: Cidr) => ip >= c.first && ip <= c.last;

export const overlaps = (a: Cidr, b: Cidr) => a.first <= b.last && b.first <= a.last;

/** Sensible defaults: gateway .1, a small reserved block, dynamic pool in the top quarter. */
export function suggestLayout(cidr: string) {
  const c = parseCidr(cidr);
  if (!c) return null;
  const size = c.last - c.first + 1;
  if (size < 8) return { gateway: intToIPv4(c.first + 1), reserved: null, dynamic: null };
  const resEnd = c.first + 1 + Math.max(2, Math.floor(size * 0.08));
  const dynStart = c.first + Math.floor(size * 0.75);
  return {
    gateway: intToIPv4(c.first + 1),
    reserved: [intToIPv4(c.first + 2), intToIPv4(resEnd)] as const,
    dynamic: [intToIPv4(dynStart), intToIPv4(c.last - 1)] as const,
  };
}
