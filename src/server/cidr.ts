// IP / CIDR matching for the trusted-proxy checks (AUTH_MODE=forward, the client address in local mode). No dependencies.
import { isIP } from 'node:net';

export interface Cidr {
  family: 4 | 6;
  /** network address as an integer */
  base: bigint;
  prefix: number;
}

function ipv4ToBig(ip: string): bigint {
  return ip.split('.').reduce((acc, part) => (acc << 8n) | BigInt(Number(part)), 0n);
}

function ipv6ToBig(ip: string): bigint | null {
  let s = ip;
  // embedded dotted quad (::ffff:1.2.3.4)
  const lastColon = s.lastIndexOf(':');
  const tail = s.slice(lastColon + 1);
  if (tail.includes('.')) {
    if (isIP(tail) !== 4) return null;
    const v4 = ipv4ToBig(tail);
    s = `${s.slice(0, lastColon + 1)}${(v4 >> 16n).toString(16)}:${(v4 & 0xffffn).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - rest.length : 0;
  if (fill < 0) return null;
  const groups = [...head, ...Array<string>(fill).fill('0'), ...rest];
  if (groups.length !== 8) return null;
  let out = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
    out = (out << 16n) | BigInt(parseInt(g, 16));
  }
  return out;
}

/** A socket address as family + integer; IPv4-mapped IPv6 (::ffff:a.b.c.d) counts as IPv4, zone ids are dropped. */
export function parseIp(raw: string | undefined | null): { family: 4 | 6; value: bigint } | null {
  if (!raw) return null;
  const ip = raw.trim().replace(/^\[|\]$/g, '').replace(/%.*$/, '');
  const fam = isIP(ip);
  if (fam === 4) return { family: 4, value: ipv4ToBig(ip) };
  if (fam !== 6) return null;
  const v = ipv6ToBig(ip);
  if (v === null) return null;
  if (v >> 32n === 0xffffn) return { family: 4, value: v & 0xffffffffn };
  return { family: 6, value: v };
}

/** `10.0.0.0/8`, `192.168.1.5`, `fd00::/8`, `::1`; null when it is neither an address nor a CIDR. */
export function parseCidr(raw: string): Cidr | null {
  const m = /^([^/]+)(?:\/(\d{1,3}))?$/.exec(raw.trim());
  if (!m) return null;
  const ip = parseIp(m[1]);
  if (!ip) return null;
  const bits = ip.family === 4 ? 32 : 128;
  let prefix = m[2] === undefined ? bits : Number(m[2]);
  // ::ffff:10.0.0.0/104 is the IPv4 network 10.0.0.0/8
  if (m[2] !== undefined && ip.family === 4 && m[1].includes(':')) prefix -= 96;
  if (prefix < 0 || prefix > bits) return null;
  const shift = BigInt(bits - prefix);
  return { family: ip.family, base: (ip.value >> shift) << shift, prefix };
}

export function ipInCidr(ip: string | undefined | null, cidr: Cidr): boolean {
  const a = parseIp(ip);
  if (!a || a.family !== cidr.family) return false;
  const bits = a.family === 4 ? 32 : 128;
  const shift = BigInt(bits - cidr.prefix);
  return (a.value >> shift) << shift === cidr.base;
}

/**
 * The client's address behind trusted reverse proxies. When the TCP peer is trusted, X-Forwarded-For is read from
 * the right (each proxy appends the address it saw) and the first entry that is not a trusted proxy is the client.
 * An untrusted peer, a missing header or a malformed entry: the last address that can be vouched for.
 */
export function clientAddress(peer: string | undefined, forwardedFor: string | string[] | undefined, trusted: (ip: string | undefined | null) => boolean): string | undefined {
  if (!peer || !trusted(peer)) return peer;
  const hops = ([] as string[]).concat(forwardedFor ?? []).join(',').split(',').map((x) => x.trim()).filter(Boolean);
  let addr = peer;
  for (let i = hops.length - 1; i >= 0; i--) {
    if (!parseIp(hops[i])) break;
    addr = hops[i];
    if (!trusted(addr)) break;
  }
  return addr;
}

/** Matcher over a list of IPs/CIDRs; throws on an entry that is neither. */
export function ipMatcher(entries: string[]): (ip: string | undefined | null) => boolean {
  const cidrs = entries.map((e) => {
    const c = parseCidr(e);
    if (!c) throw new Error(`not an IP address or CIDR: ${e}`);
    return c;
  });
  return (ip) => cidrs.some((c) => ipInCidr(ip, c));
}
