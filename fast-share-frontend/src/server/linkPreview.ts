import { lookup as dnsLookup, type LookupAddress } from "dns";
import http from "http";
import https from "https";
import { BlockList, isIP } from "net";

/**
 * Fetch a page's title/description for a link preview without becoming an SSRF hole:
 * - http(s) on default ports only, no credentials in the URL
 * - every connection resolves through safeLookup, which refuses private/internal addresses
 *   (checked at connect time, so DNS rebinding can't swap in an internal IP afterwards)
 * - redirects followed manually (max 3), each hop re-checked
 * - text/html only, first 256 KB, 4 s overall
 * Returns text only: no images, so viewers' browsers never contact the linked site.
 */

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["100::", 64],
  ["2001:db8::", 32], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
] as const) blocked.addSubnet(net, prefix, "ipv6");

export const isBlockedIp = (ip: string) => blocked.check(ip, isIP(ip) === 6 ? "ipv6" : "ipv4");

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

function safeLookup(hostname: string, options: { all?: boolean }, cb: LookupCb) {
  dnsLookup(hostname, { all: true }, (err, addrs) => {
    if (err) return cb(err, "");
    // Any internal address in the answer = refuse (attackers can mix public and private records)
    if (addrs.length === 0 || addrs.some((a) => isBlockedIp(a.address))) {
      return cb(Object.assign(new Error("blocked address"), { code: "EBLOCKED" }), "");
    }
    if (options.all) cb(null, addrs);
    else cb(null, addrs[0].address, addrs[0].family);
  });
}

export class PreviewError extends Error {}

/** Throws PreviewError for URLs we refuse to fetch. */
export function checkUrl(raw: string | URL): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new PreviewError("invalid url");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new PreviewError("only http(s)");
  if (url.username || url.password) throw new PreviewError("credentials not allowed");
  if (url.port && url.port !== "80" && url.port !== "443") throw new PreviewError("port not allowed");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // IP literals skip DNS lookup, so check them here
  if (isIP(host) && isBlockedIp(host)) throw new PreviewError("address not allowed");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new PreviewError("address not allowed");
  }
  return url;
}

const MAX_BYTES = 256 * 1024;

function fetchHtml(url: URL, signal: AbortSignal, hops = 0): Promise<string> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.get(
      url,
      {
        lookup: safeLookup as never,
        signal,
        headers: { "user-agent": "Mozilla/5.0 (compatible; FastShareLinkPreview/1.0)", accept: "text/html" },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          if (hops >= 3) return reject(new PreviewError("too many redirects"));
          try {
            return resolve(fetchHtml(checkUrl(new URL(res.headers.location, url)), signal, hops + 1));
          } catch (err) {
            return reject(err);
          }
        }
        if (status !== 200 || !String(res.headers["content-type"] ?? "").includes("text/html")) {
          res.resume();
          return reject(new PreviewError("not an html page"));
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          chunks.push(c);
          size += c.length;
          if (size >= MAX_BYTES) res.destroy(); // enough for <head>
        });
        res.on("close", () => resolve(Buffer.concat(chunks).toString("utf8")));
        res.on("error", reject);
      }
    );
    req.on("error", reject);
  });
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ")
    .trim();

export function parsePreview(html: string) {
  const meta: Record<string, string> = {};
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const content = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (key && content != null && !(key in meta)) meta[key] = content;
  }
  const titleTag = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? "";
  const title = decode(meta["og:title"] || meta["twitter:title"] || titleTag).slice(0, 200);
  const description = decode(meta["og:description"] || meta["description"] || meta["twitter:description"] || "").slice(0, 300);
  const siteName = decode(meta["og:site_name"] || "").slice(0, 80);
  return { title, description, siteName };
}

export async function getLinkPreview(raw: string) {
  const url = checkUrl(raw);
  const html = await fetchHtml(url, AbortSignal.timeout(4000));
  return { url: url.toString(), ...parsePreview(html) };
}
