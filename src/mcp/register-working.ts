import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { fetchMarketMonitorData } from "../services/coingecko.js";
import {
  SUPPORTED_SORTS,
  SUPPORTED_TIMEFRAMES,
  type MarketMonitorStructuredContent,
} from "../types.js";
import { getWidgetConnectDomains } from "./widget-connect-domains.js";

const WIDGET_URI = "ui://widget/crypto-market-monitor-v2.html";
const WIDGET_MIME_TYPE = "text/html+skybridge";

const timeframeEnum = z.enum(SUPPORTED_TIMEFRAMES);
const sortEnum = z.enum(SUPPORTED_SORTS);

function getStaticWidgetHtml() {
  return `
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  :root { color-scheme: light dark; }
  html, body { margin: 0; padding: 0; }
  body { padding: 10px; }
  #athena-crypto-widget-root {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #111827;
  }
  .mm-wrap {
    border: 1px solid rgba(107, 114, 128, 0.25);
    border-radius: 14px;
    padding: 12px;
    background: linear-gradient(180deg, rgba(255,255,255,0.92), rgba(249,250,251,0.94));
    box-shadow: 0 8px 24px rgba(17, 24, 39, 0.08);
  }
  .mm-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 10px;
    margin-bottom: 10px;
  }
  .mm-title { margin: 0; font-size: 16px; font-weight: 700; }
  .mm-subtitle { margin: 4px 0 0; opacity: 0.72; font-size: 12px; }
  .mm-loading { font-size: 11px; font-weight: 600; color: #1d4ed8; }
  .mm-controls { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
  .mm-segment {
    display: inline-flex;
    gap: 6px;
    flex-wrap: wrap;
    border: 1px solid rgba(107, 114, 128, 0.22);
    border-radius: 9999px;
    padding: 4px;
    background: rgba(255,255,255,0.65);
  }
  .mm-btn {
    border: 0;
    border-radius: 9999px;
    padding: 6px 10px;
    font-size: 11px;
    font-weight: 600;
    color: #1f2937;
    background: transparent;
    cursor: pointer;
  }
  .mm-btn-active {
    background: #111827;
    color: #ffffff;
  }
  .mm-btn[disabled] {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .mm-grid { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 8px; margin-bottom: 10px; }
  .mm-card {
    border: 1px solid rgba(107,114,128,0.22);
    border-radius: 10px;
    padding: 8px;
    background: rgba(255,255,255,0.7);
  }
  .mm-label { margin: 0; font-size: 11px; opacity: 0.7; }
  .mm-value { margin: 4px 0 0; font-size: 13px; font-weight: 650; }
  .mm-table-wrap {
    border: 1px solid rgba(107,114,128,0.18);
    border-radius: 10px;
    overflow: hidden;
    background: rgba(255,255,255,0.72);
  }
  .mm-table { width: 100%; border-collapse: collapse; font-size: 12px; }
  .mm-table th, .mm-table td { border-bottom: 1px solid rgba(107,114,128,0.18); padding: 8px 6px; text-align: left; }
  .mm-table th { font-size: 11px; text-transform: uppercase; letter-spacing: .02em; opacity: .7; background: rgba(249,250,251,0.95); }
  .mm-asset { display: flex; align-items: center; gap: 6px; min-width: 132px; }
  .mm-asset img { width: 16px; height: 16px; border-radius: 9999px; object-fit: cover; }
  .mm-pos { color: #15803d; font-weight: 650; }
  .mm-neg { color: #b91c1c; font-weight: 650; }
  .mm-status {
    padding: 10px;
    border: 1px dashed rgba(107,114,128,0.45);
    border-radius: 10px;
    font-size: 12px;
    opacity: 0.85;
    background: rgba(249,250,251,0.9);
  }
  @media (max-width: 560px) {
    .mm-head { flex-direction: column; }
    .mm-grid { grid-template-columns: 1fr; }
    .mm-table-wrap { overflow-x: auto; }
    .mm-table { min-width: 560px; }
  }
</style>
</head>
<body>
<div id="athena-crypto-widget-root">
  <div class="mm-status">Loading market data...</div>
</div>
<script>
  (function () {
    var root = document.getElementById("athena-crypto-widget-root");
    if (!root) return;
    var state = {
      data: null,
      loading: false,
      error: null,
      pendingQuery: null,
      pendingQueryKey: null,
      requestToken: 0
    };
    var SUPPORTED_SORTS = ["market_cap", "volume", "price_change"];
    var SUPPORTED_TIMEFRAMES = ["24h", "7d", "30d"];
    var SORT_LABELS = {
      market_cap: "Market Cap",
      volume: "Volume",
      price_change: "Price Change"
    };

    function escapeHtml(value) {
      return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }

    function parseToolOutput(raw) {
      if (!raw || typeof raw !== "object") return null;
      var candidate = raw.structuredContent || raw;
      if (!candidate || typeof candidate !== "object") return null;
      if (!candidate.query || !Array.isArray(candidate.assets)) return null;
      return candidate;
    }

    function normalizeQuery(query) {
      var next = query || {};
      var sortBy = SUPPORTED_SORTS.indexOf(next.sortBy) >= 0 ? next.sortBy : "market_cap";
      var timeframe = SUPPORTED_TIMEFRAMES.indexOf(next.timeframe) >= 0 ? next.timeframe : "24h";
      var quoteCurrency = String(next.quoteCurrency || "usd").toLowerCase();
      var limit = Number(next.limit || 15);
      if (!Number.isFinite(limit) || limit < 1) limit = 15;
      return {
        quoteCurrency: quoteCurrency,
        timeframe: timeframe,
        sortBy: sortBy,
        limit: limit
      };
    }

    function queryKey(query) {
      var q = normalizeQuery(query);
      return [q.quoteCurrency, q.timeframe, q.sortBy, q.limit].join("|");
    }

    function fmtCurrency(value, currency) {
      try {
        return new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: String(currency || "usd").toUpperCase(),
          maximumFractionDigits: value < 1 ? 6 : 2
        }).format(value);
      } catch (_err) {
        return String(value);
      }
    }

    function fmtPercent(value) {
      var sign = value >= 0 ? "+" : "";
      return sign + Number(value || 0).toFixed(2) + "%";
    }

    function priceChangeAt(asset, timeframe) {
      var by = asset.priceChangeByTimeframe;
      if (by && typeof by === "object" && typeof by[timeframe] === "number") {
        return Number(by[timeframe]);
      }
      return Number(asset.priceChangePercent || 0);
    }

    function sortAssetsLocally(assets, sortBy, timeframe) {
      var tf = timeframe || "24h";
      var copy = assets.slice();
      copy.sort(function (a, b) {
        if (sortBy === "volume") {
          return Number(b.totalVolume || 0) - Number(a.totalVolume || 0);
        }
        if (sortBy === "price_change") {
          return priceChangeAt(b, tf) - priceChangeAt(a, tf);
        }
        return Number(b.marketCap || 0) - Number(a.marketCap || 0);
      });
      return copy;
    }

    function deriveSummaryFromAssets(assets, timeframe) {
      if (!Array.isArray(assets) || assets.length === 0) {
        return { totalMarketCap: 0, totalVolume: 0, avgPriceChangePercent: 0 };
      }
      var tf = timeframe || "24h";
      var totalMarketCap = 0;
      var totalVolume = 0;
      var totalChange = 0;
      for (var i = 0; i < assets.length; i += 1) {
        var asset = assets[i] || {};
        totalMarketCap += Number(asset.marketCap || 0);
        totalVolume += Number(asset.totalVolume || 0);
        totalChange += priceChangeAt(asset, tf);
      }
      return {
        totalMarketCap: totalMarketCap,
        totalVolume: totalVolume,
        avgPriceChangePercent: totalChange / assets.length
      };
    }

    function normalizeAssets(assets) {
      if (!Array.isArray(assets)) return [];
      return assets.map(function (asset) {
        var item = asset || {};
        var by = item.priceChangeByTimeframe;
        if (!by || typeof by !== "object") {
          var p = Number(item.priceChangePercent || 0);
          by = { "24h": p, "7d": p, "30d": p };
        } else {
          by = {
            "24h": Number(by["24h"] || 0),
            "7d": Number(by["7d"] || 0),
            "30d": Number(by["30d"] || 0)
          };
        }
        return {
          id: item.id,
          symbol: item.symbol,
          name: item.name,
          image: item.image,
          currentPrice: Number(item.currentPrice || 0),
          priceChangePercent: Number(item.priceChangePercent || 0),
          priceChangeByTimeframe: by,
          marketCap: Number(item.marketCap || 0),
          totalVolume: Number(item.totalVolume || 0)
        };
      });
    }

    function setLoading(next) {
      state.loading = Boolean(next);
      render();
    }

    function buildControlButtons(currentSort, currentTimeframe, loading) {
      var timeframeButtons = SUPPORTED_TIMEFRAMES.map(function (timeframe) {
        var activeClass = timeframe === currentTimeframe ? " mm-btn-active" : "";
        return '<button class="mm-btn' + activeClass + '" data-kind="timeframe" data-value="' + timeframe + '" ' + (loading ? "disabled" : "") + '>' + timeframe + "</button>";
      }).join("");
      var sortButtons = SUPPORTED_SORTS.map(function (sort) {
        var activeClass = sort === currentSort ? " mm-btn-active" : "";
        return '<button class="mm-btn' + activeClass + '" data-kind="sort" data-value="' + sort + '" ' + (loading ? "disabled" : "") + '>' + escapeHtml(SORT_LABELS[sort]) + "</button>";
      }).join("");
      return '<div class="mm-controls">' +
        '<div class="mm-segment" aria-label="Timeframe">' + timeframeButtons + "</div>" +
        '<div class="mm-segment" aria-label="Sort">' + sortButtons + "</div>" +
      "</div>";
    }

    function render() {
      var data = state.data;
      if (!data) {
        root.innerHTML = '<div class="mm-status">No structured market data received yet.</div>';
        return;
      }

      var activeQuery = state.pendingQuery || normalizeQuery(data.query);
      var currency = activeQuery.quoteCurrency || "usd";
      var sortBy = activeQuery.sortBy || "market_cap";
      var timeframe = activeQuery.timeframe || "24h";
      var normalizedAssets = normalizeAssets(data.assets);
      var sortedAssets = sortAssetsLocally(normalizedAssets, sortBy, timeframe);
      var summary = deriveSummaryFromAssets(normalizedAssets, timeframe);
      var totalMarketCap = summary.totalMarketCap;
      var totalVolume = summary.totalVolume;
      var avg = summary.avgPriceChangePercent;
      var rows = sortedAssets.map(function (asset) {
        var change = priceChangeAt(asset, timeframe);
        return '<tr>' +
          '<td><div class="mm-asset"><img src="' + escapeHtml(asset.image) + '" alt="' + escapeHtml(asset.name) + '"/><span>' + escapeHtml(asset.name) + ' (' + escapeHtml(asset.symbol) + ')</span></div></td>' +
          '<td>' + escapeHtml(fmtCurrency(asset.currentPrice, currency)) + '</td>' +
          '<td class="' + (change >= 0 ? "mm-pos" : "mm-neg") + '">' + escapeHtml(fmtPercent(change)) + '</td>' +
          '<td>' + escapeHtml(fmtCurrency(asset.totalVolume, currency)) + '</td>' +
          '<td>' + escapeHtml(fmtCurrency(asset.marketCap, currency)) + '</td>' +
          '</tr>';
      }).join("");

      root.innerHTML =
        '<div class="mm-wrap">' +
          '<div class="mm-head">' +
            '<div><h2 class="mm-title">Crypto Market Monitor</h2>' +
            '<p class="mm-subtitle">Top ' + escapeHtml(normalizedAssets.length) + ' assets · ' + escapeHtml(String(timeframe)) + ' · sorted by ' + escapeHtml(String(sortBy)) + "</p></div>" +
            (state.loading ? '<div class="mm-loading">Refreshing...</div>' : "") +
          "</div>" +
          buildControlButtons(sortBy, timeframe, state.loading) +
          (state.error ? '<div class="mm-status" style="margin-bottom:10px;">' + escapeHtml(state.error) + "</div>" : "") +
          '<div class="mm-grid">' +
            '<div class="mm-card"><p class="mm-label">Total Market Cap</p><p class="mm-value">' + escapeHtml(fmtCurrency(totalMarketCap, currency)) + '</p></div>' +
            '<div class="mm-card"><p class="mm-label">Total Volume</p><p class="mm-value">' + escapeHtml(fmtCurrency(totalVolume, currency)) + '</p></div>' +
            '<div class="mm-card"><p class="mm-label">Avg Change (' + escapeHtml(String(timeframe)) + ")</p><p class=\"mm-value " + (avg >= 0 ? "mm-pos" : "mm-neg") + '">' + escapeHtml(fmtPercent(avg)) + '</p></div>' +
          '</div>' +
          '<div class="mm-table-wrap"><table class="mm-table">' +
            '<thead><tr><th>Asset</th><th>Price</th><th>Change</th><th>Volume</th><th>Market Cap</th></tr></thead><tbody>' + rows + '</tbody>' +
          '</table></div>' +
        '</div>';
    }

    async function refetchWithQuery(next) {
      var openai = window.openai || {};
      var normalizedNext = normalizeQuery(next);
      state.pendingQueryKey = queryKey(normalizedNext);
      state.pendingQuery = normalizedNext;
      state.error = null;

      setLoading(true);

      if (typeof openai.callTool !== "function") {
        if (state.data) {
          state.data.query = {
            quoteCurrency: normalizedNext.quoteCurrency,
            timeframe: normalizedNext.timeframe,
            sortBy: normalizedNext.sortBy,
            limit: normalizedNext.limit
          };
        }
        state.pendingQuery = null;
        state.pendingQueryKey = null;
        setLoading(false);
        render();
        if (openai.notifyIntrinsicHeight) openai.notifyIntrinsicHeight();
        return;
      }

      state.requestToken += 1;
      var token = state.requestToken;
      try {
        var response = await openai.callTool("get_market_monitor", {
          quoteCurrency: normalizedNext.quoteCurrency,
          timeframe: normalizedNext.timeframe,
          sortBy: normalizedNext.sortBy,
          limit: normalizedNext.limit
        });
        if (token !== state.requestToken) return;
        var parsed = parseToolOutput(response);
        if (parsed) {
          state.data = parsed;
          state.error = null;
          state.pendingQuery = null;
          state.pendingQueryKey = null;
          setLoading(false);
        }
      } catch (_err) {
        if (token !== state.requestToken) return;
        state.pendingQuery = null;
        state.pendingQueryKey = null;
        state.error = "Could not refresh market data.";
        setLoading(false);
      } finally {
        if (token === state.requestToken && openai.notifyIntrinsicHeight) {
          openai.notifyIntrinsicHeight();
        }
      }
    }

    function updateFromGlobals() {
      var openai = window.openai || {};
      var parsed = parseToolOutput(openai.toolOutput);
      if (parsed) {
        if (state.loading && state.pendingQueryKey) {
          var incomingKey = queryKey(parsed.query);
          // Ignore stale host updates while an explicit refetch is in flight.
          if (incomingKey !== state.pendingQueryKey) {
            render();
            if (openai.notifyIntrinsicHeight) openai.notifyIntrinsicHeight();
            return;
          }
          state.pendingQuery = null;
          state.pendingQueryKey = null;
          state.loading = false;
        }
        state.error = null;
        state.data = parsed;
      }
      render();
      if (openai.notifyIntrinsicHeight) openai.notifyIntrinsicHeight();
    }

    root.addEventListener("click", function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      var button = target.closest("#athena-crypto-widget-root button[data-kind]");
      if (!button) return;
      var kind = button.getAttribute("data-kind");
      var value = button.getAttribute("data-value");
      if (!kind || !value || !state.data || state.loading) return;
      if (kind === "sort" && SUPPORTED_SORTS.indexOf(value) === -1) return;
      if (kind === "timeframe" && SUPPORTED_TIMEFRAMES.indexOf(value) === -1) return;
      event.preventDefault();
      var currentQuery = normalizeQuery(state.data.query);
      var nextQuery = {
        quoteCurrency: currentQuery.quoteCurrency,
        timeframe: kind === "timeframe" ? value : currentQuery.timeframe,
        sortBy: kind === "sort" ? value : currentQuery.sortBy,
        limit: currentQuery.limit
      };
      void refetchWithQuery(nextQuery);
    });

    window.addEventListener("openai:set_globals", updateFromGlobals, { passive: true });
    updateFromGlobals();
  })();
</script>
</body>
</html>
`.trim();
}

export function createCryptoMonitorMcpServer() {
  const server = new McpServer({
    name: "crypto-market-monitor",
    version: "1.0.0",
  });

  server.registerResource(
    "crypto-market-monitor-widget",
    WIDGET_URI,
    {},
    async () => {
      const connectDomains = getWidgetConnectDomains();
      const resourceDomains = [
        "https://assets.coingecko.com",
        "https://coin-images.coingecko.com",
      ];
      const widgetDomain = process.env.WIDGET_DOMAIN;
      return {
        contents: [
          {
            uri: WIDGET_URI,
            mimeType: WIDGET_MIME_TYPE,
            text: getStaticWidgetHtml(),
            _meta: {
              ui: {
                prefersBorder: true,
                csp: {
                  connectDomains,
                  resourceDomains,
                },
                ...(widgetDomain ? { domain: widgetDomain } : {}),
              },
              "openai/widgetPrefersBorder": true,
              "openai/widgetCSP": {
                connect_domains: connectDomains,
                resource_domains: resourceDomains,
              },
              ...(widgetDomain ? { "openai/widgetDomain": widgetDomain } : {}),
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
