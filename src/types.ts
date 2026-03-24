export const SUPPORTED_TIMEFRAMES = ["24h", "7d", "30d"] as const;
export type Timeframe = (typeof SUPPORTED_TIMEFRAMES)[number];

export const SUPPORTED_SORTS = ["price_change", "volume", "market_cap"] as const;
export type SortBy = (typeof SUPPORTED_SORTS)[number];

export interface MonitorQuery {
  quoteCurrency: string;
  timeframe: Timeframe;
  sortBy: SortBy;
  limit: number;
}

/** Price change % for each window (CoinGecko `price_change_percentage` fields). */
export type PriceChangeByTimeframe = Record<Timeframe, number>;

export interface AssetSnapshot {
  id: string;
  symbol: string;
  name: string;
  image: string;
  currentPrice: number;
  marketCap: number;
  totalVolume: number;
  /** Kept for older clients; equals `priceChangeByTimeframe[query.timeframe]` from the server. */
  priceChangePercent: number;
  priceChangeByTimeframe: PriceChangeByTimeframe;
}

export interface MarketMonitorStructuredContent {
  query: MonitorQuery;
  assets: AssetSnapshot[];
  summary: {
    totalMarketCap: number;
    totalVolume: number;
    avgPriceChangePercent: number;
  };
}
