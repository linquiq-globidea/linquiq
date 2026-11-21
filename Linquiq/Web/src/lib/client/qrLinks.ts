export type QrLinkKind = "web" | "other" | "unsafe" | "text";
export type QrLinkWarning = "credentials" | "punycode" | "ip-host" | "non-standard-port";

export type QrLink = {
  raw: string;
  kind: QrLinkKind;
  url?: string;
  host?: string;
  scheme?: string;
  warnings: QrLinkWarning[];
};

export const MAX_QR_LINKS = 20;
const MAX_PAYLOAD_LENGTH = 4096;

const UNSAFE_SCHEMES = new Set([
  "javascript", "data", "vbscript", "file", "blob", "content", "intent", "about",
]);

const SCHEME_RE = /^([a-z][a-z0-9+.-]*):/i;
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

function classifyOne(rawInput: string): QrLink {
  const raw = rawInput.trim();
  const text = (): QrLink => ({ raw, kind: "text", warnings: [] });

  if (!raw || raw.length > MAX_PAYLOAD_LENGTH) return text();
  if (/\s/.test(raw)) return text();

  let candidate = raw;
  const scheme = SCHEME_RE.exec(raw)?.[1]?.toLowerCase();

  if (!scheme) {
    if (/^www\.[^./]+\.[^/]+/i.test(raw)) candidate = `https://${raw}`;
    else return text();
  } else if (scheme !== "http" && scheme !== "https") {
    return {
      raw,
      kind: UNSAFE_SCHEMES.has(scheme) ? "unsafe" : "other",
      scheme,
      warnings: [],
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return text();
  }
  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
    return text();
  }

  const warnings: QrLinkWarning[] = [];
  if (parsed.username || parsed.password) warnings.push("credentials");
  const host = parsed.hostname.toLowerCase();
  if (host.split(".").some((label) => label.startsWith("xn--"))) warnings.push("punycode");
  if (IPV4_RE.test(host) || host.startsWith("[")) warnings.push("ip-host");
  const defaultPort = parsed.protocol === "https:" ? "443" : "80";
  if (parsed.port && parsed.port !== defaultPort) warnings.push("non-standard-port");

  return { raw, kind: "web", url: parsed.toString(), host, warnings };
}

export function classifyQrPayloads(payloads: unknown[]): QrLink[] {
  const seen = new Set<string>();
  const out: QrLink[] = [];
  for (const p of payloads) {
    if (typeof p !== "string") continue;
    const item = classifyOne(p);
    if (!item.raw) continue;
    const key = item.url ?? item.raw;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= MAX_QR_LINKS) break;
  }
  return out;
}

export function qrWarningText(w: QrLinkWarning): string {
  switch (w) {
    case "credentials":
      return "Contains a username or password in the address";
    case "punycode":
      return "Domain uses look-alike (international) characters";
    case "ip-host":
      return "Points to a raw IP address";
    case "non-standard-port":
      return "Uses an unusual port";
  }
}