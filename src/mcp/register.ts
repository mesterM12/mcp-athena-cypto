import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { fetchMarketMonitorData } from "../services/coingecko.js";
import {
  SUPPORTED_SORTS,
  SUPPORTED_TIMEFRAMES,
  type MarketMonitorStructuredContent,
} from "../types.js";
import {
  DEFAULT_DEPLOYMENT_CONNECT_ORIGINS,
  getWidgetConnectDomains,
} from "./widget-connect-domains.js";

const WIDGET_URI = "ui://widget/crypto-market-monitor-v2.html";
const WIDGET_MIME_TYPE = "text/html+skybridge";

/**
 * Defaults (override with `PUBLIC_BASE_URL` / `WIDGET_DOMAIN`):
 * - MCP: https://unhectic-lochlan-unchivalric.ngrok-free.dev
 * - Athena: https://athenachat.bot
 */
const MCP_PUBLIC_URL = DEFAULT_DEPLOYMENT_CONNECT_ORIGINS[0];
const ATHENA_APP_URL = DEFAULT_DEPLOYMENT_CONNECT_ORIGINS[1];

function resolvePublicMcpOrigin(): string {
  const raw = process.env.PUBLIC_BASE_URL?.trim() || MCP_PUBLIC_URL;
  try {
    return new URL(raw).origin;
  } catch {
    return MCP_PUBLIC_URL;
  }
}

function resolveAthenaWidgetDomain(): string {
  const raw = process.env.WIDGET_DOMAIN?.trim() || ATHENA_APP_URL;
  try {
    return new URL(raw).origin;
  } catch {
    return ATHENA_APP_URL;
  }
}

function buildWidgetHtmlDocument(js: string): string {
  const apiOriginJson = JSON.stringify(resolvePublicMcpOrigin());
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Crypto Market Monitor</title>
  <script>window.__CRYPTO_MONITOR_API_ORIGIN__=${apiOriginJson};</script>
</head>
<body>
  <div id="athena-crypto-widget-root"></div>
  <script type="module">${js}</script>
</body>
</html>`;
}

const timeframeEnum = z.enum(SUPPORTED_TIMEFRAMES);
const sortEnum = z.enum(SUPPORTED_SORTS);

const LOG_PREFIX = "[crypto-market-monitor]";

/** Resolved from this file so it works from src/ (dev) and dist/ (prod). */
function getWidgetJsPath(): string {
  const currentFile = fileURLToPath(import.meta.url);
  const rootDir = path.resolve(path.dirname(currentFile), "../..");
  return path.join(rootDir, "dist/widget.js");
}

function logWidgetBundleStatus(): void {
  const widgetJsPath = getWidgetJsPath();
  if (!existsSync(widgetJsPath)) {
    console.warn(
      `${LOG_PREFIX} Widget bundle not found (run pnpm run build:widget):`,
      widgetJsPath,
    );
    return;
  }
  try {
    const js = readFileSync(widgetJsPath, "utf8");
    console.info(
      `${LOG_PREFIX} Widget bundle loaded OK:`,
      widgetJsPath,
      `(${js.length} characters)`,
    );
  } catch (err) {
    console.error(`${LOG_PREFIX} Widget bundle read failed:`, widgetJsPath, err);
  }
}

function getWidgetBundle() {
  const widgetJsPath = getWidgetJsPath();

  const js = existsSync(widgetJsPath)
    ? readFileSync(widgetJsPath, "utf8")
    : "document.body.innerHTML='<p>Widget build missing. Run pnpm run build:widget.</p>';";

  return { js };
}

export function createCryptoMonitorMcpServer() {
  logWidgetBundleStatus();

  const server = new McpServer({
    name: "crypto-market-monitor",
    version: "1.0.0",
  });

  const connectDomains = getWidgetConnectDomains();
  const resourceDomains = [
    "https://assets.coingecko.com",
    "https://coin-images.coingecko.com",
  ];
  const widgetDomain = resolveAthenaWidgetDomain();

  server.registerResource(
    "crypto-market-monitor-widget",
    WIDGET_URI,
    {
      title: "Crypto Market Monitor Widget",
      description:
        "Interactive crypto market monitor with timeframe and sort controls.",
      mimeType: WIDGET_MIME_TYPE,
    },
    async () => {
      const { js } = getWidgetBundle();
      return {
        contents: [
          {
            uri: WIDGET_URI,
            mimeType: WIDGET_MIME_TYPE,
            text: buildWidgetHtmlDocument(js),
            _meta: {
              ui: {
                prefersBorder: true,
                csp: {
                  connectDomains,
                  resourceDomains,
                },
                domain: widgetDomain,
              },
              "openai/widgetPrefersBorder": true,
              "openai/widgetCSP": {
                connect_domains: connectDomains,
                resource_domains: resourceDomains,
              },
              "openai/widgetDomain": widgetDomain,
              "openai/widgetDescription":
                "Explore crypto leaders by price movement, volume, and market cap across multiple timeframes.",
              "ui/widgetDescription":
                "Explore crypto leaders by price movement, volume, and market cap across multiple timeframes.",
            },
          },
        ],
      };
    },
  );

  server.registerTool(
    "get_market_monitor",
    {
      title: "Get Crypto Market Monitor",
      description:
        "Retrieve leading crypto assets and compare them by price movement, volume, and market cap over a selected timeframe.",
      inputSchema: {
        quoteCurrency: z.string().default("usd"),
        timeframe: timeframeEnum.default("24h"),
        sortBy: sortEnum.default("market_cap"),
        limit: z.number().int().min(5).max(50).default(15),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
        destructiveHint: false,
      },
      _meta: {
        ui: {
          resourceUri: WIDGET_URI,
          visibility: ["model", "app"],
        },
        "openai/outputTemplate": WIDGET_URI,
        "ui/outputTemplate": WIDGET_URI,
        "openai/widgetAccessible": true,
      },
    },
    async ({
      quoteCurrency = "usd",
      timeframe = "24h",
      sortBy = "market_cap",
      limit = 15,
    }) => {
      const data: MarketMonitorStructuredContent = await fetchMarketMonitorData({
        quoteCurrency: quoteCurrency.toLowerCase(),
        timeframe,
        sortBy,
        limit,
      });
      const structuredContent = data as unknown as Record<string, unknown>;

      return {
        structuredContent,
        content: [
          {
            type: "text" as const,
            text: `Showing ${data.assets.length} assets in ${data.query.quoteCurrency.toUpperCase()} ranked by ${data.query.sortBy} over ${data.query.timeframe}.`,
          },
        ],
        _meta: {
          "openai/outputTemplate": WIDGET_URI,
          "ui/outputTemplate": WIDGET_URI,
          "openai/widgetAccessible": true,
          fetchedAt: new Date().toISOString(),
          assetsById: Object.fromEntries(data.assets.map((asset) => [asset.id, asset])),
        },
      };
    },
  );

  return server;
}
