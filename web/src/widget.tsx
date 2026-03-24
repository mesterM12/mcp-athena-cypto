import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
// @ts-expect-error — esbuild bundles .css as a UTF-8 string (--loader:.css=text)
import widgetCss from "./widget.css";

const style = document.createElement("style");
style.textContent = widgetCss;
document.head.appendChild(style);

type Timeframe = "24h" | "7d" | "30d";
type SortBy = "price_change" | "volume" | "market_cap";

type Asset = {
  id: string;
  symbol: string;
  name: string;
  image: string;
  currentPrice: number;
  marketCap: number;
  totalVolume: number;
  priceChangePercent: number;
  priceChangeByTimeframe?: Record<Timeframe, number>;
};

type ToolOutput = {
  query: {
    quoteCurrency: string;
    timeframe: Timeframe;
    sortBy: SortBy;
    limit: number;
  };
  assets: Asset[];
  summary: {
    totalMarketCap: number;
    totalVolume: number;
    avgPriceChangePercent: number;
  };
};

type WidgetState = {
  timeframe?: Timeframe;
  sortBy?: SortBy;
  selectedAssetId?: string;
};

declare global {
  interface Window {
    __CRYPTO_MONITOR_API_ORIGIN__?: string;
    openai?: {
      toolOutput?: unknown;
      widgetState?: WidgetState;
      locale?: string;
      callTool?: (name: string, args: Record<string, unknown>) => Promise<unknown>;
      setWidgetState?: (state: WidgetState) => void;
      notifyIntrinsicHeight?: () => void;
    };
  }
}

const TIMEFRAMES: Timeframe[] = ["24h", "7d", "30d"];
const SORTS: { id: SortBy; label: string }[] = [
  { id: "market_cap", label: "Market Cap" },
  { id: "volume", label: "Volume" },
  { id: "price_change", label: "Price Change" },
];

function formatCurrency(value: number, currency: string, locale = "en-US") {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currency.toUpperCase(),
    maximumFractionDigits: value < 1 ? 6 : 2,
  }).format(value);
}

function formatNumber(value: number, locale = "en-US") {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}

function formatPercent(value: number, locale = "en-US") {
  return `${new Intl.NumberFormat(locale, {
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  }).format(value)}%`;
}

function parseToolOutput(raw: unknown): ToolOutput | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate =
    (raw as { structuredContent?: unknown }).structuredContent ?? raw;
  if (!candidate || typeof candidate !== "object") return null;

  const typed = candidate as ToolOutput;
  if (!typed.query || !Array.isArray(typed.assets) || !typed.summary) return null;
  return typed;
}

function withTimeframePrices(asset: Asset): Asset & { priceChangeByTimeframe: Record<Timeframe, number> } {
  const by = asset.priceChangeByTimeframe ?? {
    "24h": asset.priceChangePercent,
    "7d": asset.priceChangePercent,
    "30d": asset.priceChangePercent,
  };
  return { ...asset, priceChangeByTimeframe: by };
}

function normalizeToolOutput(raw: ToolOutput): ToolOutput {
  return {
    ...raw,
    assets: raw.assets.map((a) => withTimeframePrices(a)),
  };
}

/** Detect real tool / refresh payload changes; ignore redundant set_globals from the host. */
function toolOutputSignature(parsed: ToolOutput): string {
  return JSON.stringify({
    quoteCurrency: parsed.query.quoteCurrency,
    timeframe: parsed.query.timeframe,
    sortBy: parsed.query.sortBy,
    limit: parsed.query.limit,
    assetIds: parsed.assets.map((a) => a.id),
    summary: parsed.summary,
  });
}

function sortAssetsForView(
  assets: (Asset & { priceChangeByTimeframe: Record<Timeframe, number> })[],
  sortBy: SortBy,
  timeframe: Timeframe,
): (Asset & { priceChangeByTimeframe: Record<Timeframe, number> })[] {
  const copy = assets.map((a) => ({ ...a }));
  copy.sort((a, b) => {
    if (sortBy === "volume") return b.totalVolume - a.totalVolume;
    if (sortBy === "price_change") {
      return b.priceChangeByTimeframe[timeframe] - a.priceChangeByTimeframe[timeframe];
    }
    return b.marketCap - a.marketCap;
  });
  return copy;
}

function summaryForTimeframe(
  assets: (Asset & { priceChangeByTimeframe: Record<Timeframe, number> })[],
  timeframe: Timeframe,
): ToolOutput["summary"] {
  let totalMarketCap = 0;
  let totalVolume = 0;
  let totalChange = 0;
  for (const a of assets) {
    totalMarketCap += a.marketCap;
    totalVolume += a.totalVolume;
    totalChange += a.priceChangeByTimeframe[timeframe];
  }
  const n = assets.length;
  return {
    totalMarketCap,
    totalVolume,
    avgPriceChangePercent: n === 0 ? 0 : totalChange / n,
  };
}

function App() {
  const initialState = window.openai?.widgetState ?? {};
  const [timeframe, setTimeframe] = useState<Timeframe>(initialState.timeframe ?? "24h");
  const [sortBy, setSortBy] = useState<SortBy>(initialState.sortBy ?? "market_cap");
  const [selectedAssetId, setSelectedAssetId] = useState<string | undefined>(
    initialState.selectedAssetId,
  );
  const [data, setData] = useState<ToolOutput | null>(() => {
    const p = parseToolOutput(window.openai?.toolOutput);
    return p ? normalizeToolOutput(p) : null;
  });
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastToolOutputSigRef = useRef<string | null>(null);

  const normalizedAssets = useMemo(() => {
    if (!data) return [];
    return data.assets.map((a) => withTimeframePrices(a));
  }, [data]);

  const viewAssets = useMemo(
    () => sortAssetsForView(normalizedAssets, sortBy, timeframe),
    [normalizedAssets, sortBy, timeframe],
  );

  const viewSummary = useMemo(
    () => summaryForTimeframe(normalizedAssets, timeframe),
    [normalizedAssets, timeframe],
  );

  useEffect(() => {
    const handler = () => {
      const parsed = parseToolOutput(window.openai?.toolOutput);
      if (parsed) {
        const sig = toolOutputSignature(parsed);
        // Host often re-fires set_globals after setWidgetState with the same toolOutput.
        // Syncing timeframe/sort from parsed.query then wiped local UI state on every click.
        if (sig !== lastToolOutputSigRef.current) {
          lastToolOutputSigRef.current = sig;
          setData(normalizeToolOutput(parsed));
          setError(null);
        }
      }
      window.openai?.notifyIntrinsicHeight?.();
    };
    window.addEventListener("openai:set_globals", handler as EventListener);
    return () => window.removeEventListener("openai:set_globals", handler as EventListener);
  }, []);

  useEffect(() => {
    if (!data || data.assets.length === 0) return;
    if (!selectedAssetId || !data.assets.some((asset) => asset.id === selectedAssetId)) {
      setSelectedAssetId(data.assets[0].id);
    }
  }, [data, selectedAssetId]);

  const selectedAsset = useMemo(
    () => viewAssets.find((asset) => asset.id === selectedAssetId) ?? null,
    [viewAssets, selectedAssetId],
  );

  function applyControls(nextTimeframe: Timeframe, nextSortBy: SortBy) {
    setTimeframe(nextTimeframe);
    setSortBy(nextSortBy);
    window.openai?.setWidgetState?.({
      timeframe: nextTimeframe,
      sortBy: nextSortBy,
      selectedAssetId,
    });
    window.openai?.notifyIntrinsicHeight?.();
  }

  async function refreshFromBackend() {
    const origin = window.__CRYPTO_MONITOR_API_ORIGIN__?.replace(/\/$/, "");
    if (!origin || !data) return;
    const q = data.query;
    setRefreshing(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        quoteCurrency: q.quoteCurrency,
        limit: String(q.limit),
        timeframe: q.timeframe,
        sortBy: q.sortBy,
      });
      const headers: HeadersInit = {};
      // ngrok free tier returns an interstitial HTML page (no CORS) unless this header is set.
      if (origin.includes("ngrok")) {
        headers["ngrok-skip-browser-warning"] = "true";
      }
      const res = await fetch(`${origin}/public/market-monitor?${params}`, {
        headers,
      });
      if (!res.ok) {
        throw new Error(`Refresh failed (${res.status})`);
      }
      const json: unknown = await res.json();
      const parsed = parseToolOutput(json);
      if (!parsed) {
        throw new Error("Invalid data from server");
      }
      const norm = normalizeToolOutput(parsed);
      lastToolOutputSigRef.current = toolOutputSignature(norm);
      setData(norm);
      setTimeframe(norm.query.timeframe);
      setSortBy(norm.query.sortBy);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refresh failed");
    } finally {
      setRefreshing(false);
      window.openai?.notifyIntrinsicHeight?.();
    }
  }

  const currency = data?.query.quoteCurrency ?? "usd";
  const locale = window.openai?.locale ?? "en-US";
  const canRefresh = Boolean(window.__CRYPTO_MONITOR_API_ORIGIN__?.trim());

  return (
    <div className="app">
      <div className="row">
        <div>
          <h1 className="title">Crypto Market Monitor</h1>
          <p className="subtitle">Compare assets by movement, volume, and market cap.</p>
        </div>
        <div className="controls">
          {TIMEFRAMES.map((option) => (
            <button
              key={option}
              className={`btn ${timeframe === option ? "active" : ""}`}
              onClick={() => {
                applyControls(option, sortBy);
              }}
              disabled={refreshing}
            >
              {option}
            </button>
          ))}
          <select
            className="select"
            value={sortBy}
            disabled={refreshing}
            onChange={(event) => {
              const nextSort = event.target.value as SortBy;
              applyControls(timeframe, nextSort);
            }}
          >
            {SORTS.map((sort) => (
              <option key={sort.id} value={sort.id}>
                Sort: {sort.label}
              </option>
            ))}
          </select>
          {canRefresh && (
            <button
              type="button"
              className="btn"
              disabled={refreshing}
              onClick={() => void refreshFromBackend()}
            >
              {refreshing ? "Refreshing…" : "Refresh data"}
            </button>
          )}
        </div>
      </div>

      {error && <div className="status">{error}</div>}

      {!data && !error && <div className="status">Loading market data...</div>}

      {data && (
        <>
          <div className="summary">
            <div className="card">
              <p className="label">Total Market Cap</p>
              <p className="value">{formatCurrency(viewSummary.totalMarketCap, currency, locale)}</p>
            </div>
            <div className="card">
              <p className="label">Total Volume</p>
              <p className="value">{formatCurrency(viewSummary.totalVolume, currency, locale)}</p>
            </div>
            <div className="card">
              <p className="label">Avg Price Change ({timeframe})</p>
              <p
                className={`value ${
                  viewSummary.avgPriceChangePercent >= 0 ? "chip-pos" : "chip-neg"
                }`}
              >
                {formatPercent(viewSummary.avgPriceChangePercent, locale)}
              </p>
            </div>
          </div>

          <table className="table">
            <thead>
              <tr>
                <th>Asset</th>
                <th>Price</th>
                <th>Change</th>
                <th>Volume</th>
                <th>Market Cap</th>
              </tr>
            </thead>
            <tbody>
              {viewAssets.map((asset) => {
                const change = asset.priceChangeByTimeframe[timeframe];
                return (
                  <tr
                    key={asset.id}
                    className={`clickable ${selectedAssetId === asset.id ? "selected" : ""}`}
                    onClick={() => {
                      setSelectedAssetId(asset.id);
                      window.openai?.setWidgetState?.({
                        timeframe,
                        sortBy,
                        selectedAssetId: asset.id,
                      });
                    }}
                  >
                    <td>
                      <div className="asset">
                        <img src={asset.image} alt={`${asset.name} logo`} />
                        <div>
                          {asset.name} ({asset.symbol})
                        </div>
                      </div>
                    </td>
                    <td>{formatCurrency(asset.currentPrice, currency, locale)}</td>
                    <td className={change >= 0 ? "chip-pos" : "chip-neg"}>
                      {formatPercent(change, locale)}
                    </td>
                    <td>{formatCurrency(asset.totalVolume, currency, locale)}</td>
                    <td>{formatCurrency(asset.marketCap, currency, locale)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {selectedAsset && (
            <section className="detail">
              <p className="label">Selected Asset Detail</p>
              <div className="detail-grid">
                <p className="value">
                  Price: {formatCurrency(selectedAsset.currentPrice, currency, locale)}
                </p>
                <p className="value">
                  Rank Signal:{" "}
                  {viewAssets.findIndex((asset) => asset.id === selectedAsset.id) + 1} /{" "}
                  {formatNumber(viewAssets.length, locale)}
                </p>
                <p className="value">
                  Volume: {formatCurrency(selectedAsset.totalVolume, currency, locale)}
                </p>
                <p className="value">
                  Market Cap: {formatCurrency(selectedAsset.marketCap, currency, locale)}
                </p>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

const rootElement = document.getElementById("athena-crypto-widget-root");
if (rootElement) {
  createRoot(rootElement).render(<App />);
}
