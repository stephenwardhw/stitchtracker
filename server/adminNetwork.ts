import type { NextFunction, Request, Response } from 'express';
import net from 'net';

const DEFAULT_ADMIN_ALLOWED_CIDRS =
  '127.0.0.1/32,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,fc00::/7';

interface ParsedCidr {
  family: 4 | 6;
  network: bigint;
  prefix: number;
  mask: bigint;
  raw: string;
}

export interface AdminNetworkConfig {
  enabled: boolean;
  cidrs: ParsedCidr[];
  trustProxy: boolean | number | string | string[];
}

function normalizeIpString(raw: string): string {
  let value = raw.trim();
  if (!value) return '';

  // Strip surrounding brackets on IPv6 literals, e.g. [::1]
  if (value.startsWith('[') && value.endsWith(']')) {
    value = value.slice(1, -1);
  }

  // Strip IPv6 zone identifier, e.g. fe80::1%eth0
  const zoneIndex = value.indexOf('%');
  if (zoneIndex !== -1) {
    value = value.slice(0, zoneIndex);
  }

  // Normalize IPv4-mapped IPv6 addresses (::ffff:192.168.1.10 -> 192.168.1.10)
  const v4MappedMatch = value.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (v4MappedMatch && net.isIPv4(v4MappedMatch[1])) {
    return v4MappedMatch[1];
  }

  return value;
}

function ipv4ToBigInt(ip: string): bigint | null {
  if (!net.isIPv4(ip)) return null;
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return null;
  }
  return (
    (BigInt(parts[0]) << 24n) |
    (BigInt(parts[1]) << 16n) |
    (BigInt(parts[2]) << 8n) |
    BigInt(parts[3])
  );
}

function ipv6ToBigInt(ip: string): bigint | null {
  if (!net.isIPv6(ip)) return null;

  let working = ip.toLowerCase();

  // Convert trailing embedded IPv4 segment (e.g. 64:ff9b::10.0.0.1) to two hex groups
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.slice(lastColon + 1).includes('.')) {
    const embeddedV4 = ipv4ToBigInt(working.slice(lastColon + 1));
    if (embeddedV4 === null) return null;
    const high = Number((embeddedV4 >> 16n) & 0xffffn).toString(16);
    const low = Number(embeddedV4 & 0xffffn).toString(16);
    working = `${working.slice(0, lastColon)}:${high}:${low}`;
  }

  const halves = working.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];

  let groups: string[];
  if (halves.length === 2) {
    const missing = 8 - (left.length + right.length);
    if (missing < 0) return null;
    groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  } else {
    if (left.length !== 8) return null;
    groups = left;
  }

  let result = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    result = (result << 16n) | BigInt(parseInt(group, 16));
  }
  return result;
}

function makeMask(bits: number, prefix: number): bigint {
  if (prefix === 0) return 0n;
  const full = (1n << BigInt(bits)) - 1n;
  return (full << BigInt(bits - prefix)) & full;
}

function parseCidrEntry(rawEntry: string): ParsedCidr | null {
  const trimmed = rawEntry.trim();
  if (!trimmed) return null;

  const parts = trimmed.split('/');
  if (parts.length > 2) return null;

  const ipPart = normalizeIpString(parts[0]);
  const family = net.isIP(ipPart);
  if (family !== 4 && family !== 6) return null;

  const maxBits = family === 4 ? 32 : 128;
  let prefix = maxBits;

  if (parts.length === 2) {
    const prefixStr = parts[1].trim();
    if (!/^\d+$/.test(prefixStr)) return null;
    prefix = Number(prefixStr);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > maxBits) return null;
  }

  const addr = family === 4 ? ipv4ToBigInt(ipPart) : ipv6ToBigInt(ipPart);
  if (addr === null) return null;

  const mask = makeMask(maxBits, prefix);
  return {
    family,
    network: addr & mask,
    prefix,
    mask,
    raw: trimmed,
  };
}

function parseBooleanEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return fallback;
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

function parseTrustProxyEnv(value: string | undefined): boolean | number | string | string[] {
  if (value === undefined || !value.trim()) {
    // Only trust proxy forwarding headers from local loopback reverse proxies (e.g. nginx) by default
    return 'loopback';
  }
  const trimmed = value.trim();
  const lower = trimmed.toLowerCase();
  if (lower === 'false' || lower === '0') return false;
  if (lower === 'true') {
    console.warn(
      '[AdminNetwork] TRUST_PROXY=true trusts all upstream proxies. Ensure direct access to the Node port is blocked by a firewall.'
    );
    return true;
  }
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  if (trimmed.includes(',')) {
    return trimmed
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  return trimmed;
}

function loadAdminNetworkConfig(): AdminNetworkConfig {
  const enabled = parseBooleanEnv(process.env.ADMIN_VPN_RESTRICT_ENABLED, true);
  const rawList =
    process.env.ADMIN_ALLOWED_CIDRS === undefined
      ? DEFAULT_ADMIN_ALLOWED_CIDRS
      : process.env.ADMIN_ALLOWED_CIDRS;

  const cidrs: ParsedCidr[] = [];
  for (const entry of rawList.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const parsed = parseCidrEntry(trimmed);
    if (!parsed) {
      console.warn(`[AdminNetwork] Ignoring invalid ADMIN_ALLOWED_CIDRS entry: "${trimmed}"`);
      continue;
    }
    cidrs.push(parsed);
  }

  if (enabled && cidrs.length === 0) {
    console.warn(
      '[AdminNetwork] ADMIN_VPN_RESTRICT_ENABLED is true but ADMIN_ALLOWED_CIDRS has no valid entries; all /admin access will be denied.'
    );
  }

  return {
    enabled,
    cidrs,
    trustProxy: parseTrustProxyEnv(process.env.TRUST_PROXY),
  };
}

let cachedConfig: AdminNetworkConfig | null = null;

export function getAdminNetworkConfig(): AdminNetworkConfig {
  if (!cachedConfig) {
    cachedConfig = loadAdminNetworkConfig();
  }
  return cachedConfig;
}

export function getClientIp(req: Request): string {
  const candidate = req.ip || req.socket?.remoteAddress || '';
  return normalizeIpString(candidate);
}

export function getRawSocketIp(req: Request): string {
  return normalizeIpString(req.socket?.remoteAddress || '');
}

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'code',
  'password',
  'passwd',
  'pwd',
  'resetcode',
  'setupcode',
  'key',
  'apikey',
  'secret',
  'auth',
  'session',
  'access_token',
  'refresh_token',
  'id_token',
]);

export function sanitizeLogValue(value: string, maxLength = 300): string {
  const cleaned = value.replace(/[\x00-\x1f\x7f]/g, ' ');
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength)}…` : cleaned;
}

export function sanitizeRequestUrl(rawUrl: string): string {
  const qIndex = rawUrl.indexOf('?');
  if (qIndex === -1) {
    return sanitizeLogValue(rawUrl, 300);
  }
  const pathname = rawUrl.slice(0, qIndex);
  const queryString = rawUrl.slice(qIndex + 1);
  try {
    const params = new URLSearchParams(queryString);
    for (const key of Array.from(params.keys())) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        params.set(key, '[REDACTED]');
      }
    }
    const serialized = params.toString();
    return sanitizeLogValue(serialized ? `${pathname}?${serialized}` : pathname, 300);
  } catch {
    return sanitizeLogValue(pathname, 300);
  }
}

export function isIpAllowedByCidrs(rawIp: string, cidrs: ParsedCidr[]): boolean {
  const ip = normalizeIpString(rawIp);
  const family = net.isIP(ip);
  if (family !== 4 && family !== 6) return false;

  const addr = family === 4 ? ipv4ToBigInt(ip) : ipv6ToBigInt(ip);
  if (addr === null) return false;

  for (const cidr of cidrs) {
    if (cidr.family !== family) continue;
    if ((addr & cidr.mask) === cidr.network) {
      return true;
    }
  }
  return false;
}

export function isRequestAllowedForAdmin(req: Request): boolean {
  const config = getAdminNetworkConfig();
  if (!config.enabled) return true;
  const clientIp = getClientIp(req);
  if (!clientIp) return false;
  return isIpAllowedByCidrs(clientIp, config.cidrs);
}

export function isAdminRoutePath(rawPath: string): boolean {
  let decoded = rawPath;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return rawPath.toLowerCase().includes('admin');
  }
  const normalized = decoded.replace(/\/{2,}/g, '/').toLowerCase();
  return normalized === '/admin' || normalized.startsWith('/admin/');
}

function renderBlockedAdminHtml(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title>403 — Access Restricted</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        padding: 1.5rem;
        font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
        background: #f8fafc;
        color: #0f172a;
      }
      main {
        max-width: 28rem;
        width: 100%;
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 1rem;
        padding: 2rem;
        box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
      }
      h1 {
        margin: 0 0 0.75rem;
        font-size: 1.25rem;
        font-weight: 700;
      }
      p {
        margin: 0 0 1.25rem;
        font-size: 0.9375rem;
        line-height: 1.5;
        color: #475569;
      }
      a {
        display: inline-block;
        padding: 0.625rem 1rem;
        border-radius: 0.75rem;
        background: #0f5c6e;
        color: #ffffff;
        text-decoration: none;
        font-size: 0.875rem;
        font-weight: 600;
      }
    </style>
  </head>
  <body>
    <main>
      <h1>Access Restricted</h1>
      <p>The Rowline administration area is only available from the local VPN network.</p>
      <a href="/">Return to Rowline</a>
    </main>
  </body>
</html>`;
}

export function requireAdminNetwork(req: Request, res: Response, next: NextFunction): void {
  if (isRequestAllowedForAdmin(req)) {
    next();
    return;
  }
  const clientIp = sanitizeLogValue(getClientIp(req) || 'unknown', 100);
  const safeUrl = sanitizeRequestUrl(req.originalUrl || req.url);
  console.warn(`[AdminNetwork] Blocked API request ${req.method} ${safeUrl} from ${clientIp}`);
  res.setHeader('Cache-Control', 'no-store');
  res.status(403).json({
    error: 'Administration is restricted to the local VPN network.',
  });
}

export function guardAdminPageRequest(req: Request, res: Response, next: NextFunction): void {
  if (!isAdminRoutePath(req.path)) {
    next();
    return;
  }
  if (isRequestAllowedForAdmin(req)) {
    next();
    return;
  }
  const clientIp = sanitizeLogValue(getClientIp(req) || 'unknown', 100);
  const safeUrl = sanitizeRequestUrl(req.originalUrl || req.url);
  console.warn(`[AdminNetwork] Blocked page request ${req.method} ${safeUrl} from ${clientIp}`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.status(403).type('html').send(renderBlockedAdminHtml());
}
