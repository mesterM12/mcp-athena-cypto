import { z } from "zod";
import {
  type AssetSnapshot,
  type MarketMonitorStructuredContent,
  type MonitorQuery,
  type Timeframe,
} from "../types.js";

const COINGECKO_BASE_URL = "https://api.coingecko.com/api/v3";
const CACHE_TTL_MS = 20_000;

const coinSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  image: z.string().url().catch(""),
  current_price: z.number().catch(0),
  market_cap: z.number().catch(0),
  total_volume: z.number().catch(0),
  price_change_percentage_24h: z.number().nullable().optional(),
  price_change_percentage_7d_in_currency: z.number().nullable().optional(),
  price_change_percentage_30d_in_currency: z.number().nullable().optional(),
});

const marketResponseSchema = z.array(coinSchema);

/** Cache raw assets by quote + limit only; timeframe/sort are client-side. */
const rawCache = new Map<string, { expiresAt: number; assets: AssetSnapshot[] }>();

function coinToAssetSnapshot(coin: z.infer<typeof coinSchema>): AssetSnapshot {
  const priceChangeByTimeframe = {
    "24h": coin.price_change_percentage_24h ?? 0,
    "7d": coin.price_change_percentage_7d_in_currency ?? 0,
    "30d": coin.price_change_percentage_30d_in_currency ?? 0,
  } satisfies AssetSnapshot["priceChangeByTimeframe"];

  return {
    id: coin.id,
    symbol: coin.symbol.toUpperCase(),
    name: coin.name,
    image: coin.image,
    currentPrice: coin.current_price,
    marketCap: coin.market_cap,
    totalVolume: coin.total_volume,
    priceChangeByTimeframe,
    priceChangePercent: 0,
  };
}

export function sortAssetsBy(
  assets: AssetSnapshot[],
  sortBy: MonitorQuery["sortBy"],
  timeframe: Timeframe,
): AssetSnapshot[] {
  const sorted = [...assets];
  if (sortBy === "volume") {
    sorted.sort((a, b) => b.totalVolume - a.totalVolume);
  } else if (sortBy === "market_cap") {
    sorted.sort((a, b) => b.marketCap - a.marketCap);
  } else {
    sorted.sort(
      (a, b) =>
        b.priceChangeByTimeframe[timeframe] - a.priceChangeByTimeframe[timeframe],
    );
  }
  return sorted;
}

export function summarizeFor(
  assets: AssetSnapshot[],
  timeframe: Timeframe,
): MarketMonitorStructuredContent["summary"] {
  const totals = assets.reduce(
    (acc, asset) => {
      acc.totalMarketCap += asset.marketCap;
      acc.totalVolume += asset.totalVolume;
      acc.totalPriceChange += asset.priceChangeByTimeframe[timeframe];
      return acc;
    },
    { totalMarketCap: 0, totalVolume: 0, totalPriceChange: 0 },
  );

  return {
    totalMarketCap: totals.totalMarketCap,
    totalVolume: totals.totalVolume,
    avgPriceChangePercent:
      assets.length === 0 ? 0 : totals.totalPriceChange / assets.length,
  };
}

function alignLegacyPricePercent(assets: AssetSnapshot[], timeframe: Timeframe): AssetSnapshot[] {
  return assets.map((a) => ({
    ...a,
    priceChangePercent: a.priceChangeByTimeframe[timeframe],
  }));
}

async function fetchRawAssets(quoteCurrency: string, limit: number): Promise<AssetSnapshot[]> {
  const key = `${quoteCurrency}:${limit}`;
  const now = Date.now();
  const cached = rawCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.assets;
  }

  const params = new URLSearchParams({
    vs_currency: quoteCurrency,
    order: "market_cap_desc",
    per_page: String(limit),
    page: "1",
    sparkline: "false",
    price_change_percentage: "24h,7d,30d",
  });
  const url = `${COINGECKO_BASE_URL}/coins/markets?${params.toString()}`;

  const response = await fetch(url, {
    headers: {
      accept: "application/json",
    },
  });

  if (!response.ok) {
    throw new Error(`CoinGecko request failed with status ${response.status}`);
  }

  const json = await response.json();
  const coins = marketResponseSchema.parse(json);
  const assets = coins.map(coinToAssetSnapshot);

  rawCache.set(key, { expiresAt: now + CACHE_TTL_MS, assets });
  return assets;
}

export async function fetchMarketMonitorData(
  query: MonitorQuery,
): Promise<MarketMonitorStructuredContent> {
  const raw = await fetchRawAssets(query.quoteCurrency, query.limit);
  const sorted = sortAssetsBy(raw, query.sortBy, query.timeframe);
  const assets = alignLegacyPricePercent(sorted, query.timeframe);
  return {
    query,
    assets,
    summary: summarizeFor(assets, query.timeframe),
  };
}
