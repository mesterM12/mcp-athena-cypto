/**
 * Domains the Skybridge widget may connect to. CoinGecko is for data; the
 * parent app origin is for the host's `callTool` bridge. Set
 * WIDGET_CSP_CONNECT_DOMAINS (comma-separated URLs) for extra hosts (e.g. Athena).
 *
 * `DEFAULT_DEPLOYMENT_CONNECT_ORIGINS` matches defaults in `register.ts` (public MCP + Athena).
 */
export const DEFAULT_DEPLOYMENT_CONNECT_ORIGINS = [
  "https://unhectic-lochlan-unchivalric.ngrok-free.dev",
  "https://athenachat.bot",
] as const;

function addOrigin(out: Set<string>, value: string) {
  try {
    out.add(new URL(value).origin);
  } catch {
    const t = value.replace(/\/$/, "");
    if (t) out.add(t);
  }
}

export function getWidgetConnectDomains(): string[] {
  const out = new Set<string>(["https://api.coingecko.com", "https://chatgpt.com"]);
  for (const o of DEFAULT_DEPLOYMENT_CONNECT_ORIGINS) addOrigin(out, o);
  const publicBase = process.env.PUBLIC_BASE_URL?.trim();
  if (publicBase) addOrigin(out, publicBase);
  const extra = process.env.WIDGET_CSP_CONNECT_DOMAINS?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (extra) for (const d of extra) addOrigin(out, d);
  return [...out];
}
