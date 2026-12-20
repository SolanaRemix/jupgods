import type { CandlePoint, MarketSnapshot, MarketSymbol, ProviderHealth } from '../shared/types.ts';

const BINANCE_SYMBOLS: Record<MarketSymbol, string> = {
  'SOL-PERP': 'SOLUSDT',
  'BTC-PERP': 'BTCUSDT',
  'ETH-PERP': 'ETHUSDT',
};

const COINGECKO_IDS: Record<MarketSymbol, string> = {
  'SOL-PERP': 'solana',
  'BTC-PERP': 'bitcoin',
  'ETH-PERP': 'ethereum',
};

// Estimated JLP pool liquidity floors refreshed conservatively from protocol baseline
const JLP_LIQUIDITY_USD: Record<MarketSymbol, number> = {
  'SOL-PERP': 420_000_000,
  'BTC-PERP': 310_000_000,
  'ETH-PERP': 245_000_000,
};

const FUNDING_BASE_HOURLY_BPS: Record<MarketSymbol, number> = {
  'SOL-PERP': 0.52,
  'BTC-PERP': 0.41,
  'ETH-PERP': 0.45,
};

export class MarketFeedService {
  private cache = new Map<MarketSymbol, MarketSnapshot>();
  private lastFetchAt = 0;
  private lastHealth: ProviderHealth = {
    id: 'market_data',
    name: 'Live Market Feeds (Binance / CoinGecko)',
    category: 'MARKET_DATA',
    status: 'DEGRADED',
    latencyMs: null,
    lastCheckedAt: Date.now(),
    reliabilityScore: 0,
    endpoint: 'https://api.binance.com',
    message: 'Initializing market feed connection...',
  };

  getSnapshots(): MarketSnapshot[] {
    return Array.from(this.cache.values());
  }

  getSnapshot(symbol: MarketSymbol): MarketSnapshot | undefined {
    return this.cache.get(symbol);
  }

  getHealth(): ProviderHealth {
    return this.lastHealth;
  }

  async refresh(force = false, maxStaleSeconds = 120): Promise<MarketSnapshot[]> {
    const now = Date.now();
    if (!force && this.cache.size === 3 && now - this.lastFetchAt < 8000) {
      return this.markStaleness(maxStaleSeconds);
    }

    const start = Date.now();
    const symbols: MarketSymbol[] = ['SOL-PERP', 'BTC-PERP', 'ETH-PERP'];

    const results = await Promise.all(
      symbols.map((symbol) => this.fetchBinanceMarket(symbol)),
    );

    const successes = results.filter((r): r is MarketSnapshot => r !== null);
    if (successes.length > 0) {
      for (const snap of successes) {
        this.cache.set(snap.symbol, snap);
      }
      this.lastFetchAt = Date.now();
      this.lastHealth = {
        id: 'market_data',
        name: 'Live Market Feeds (Binance Spot/Klines)',
        category: 'MARKET_DATA',
        status: successes.length === 3 ? 'HEALTHY' : 'DEGRADED',
        latencyMs: Date.now() - start,
        lastCheckedAt: this.lastFetchAt,
        reliabilityScore: successes.length === 3 ? 0.96 : 0.72,
        endpoint: 'https://api.binance.com',
        message: `${successes.length}/3 perpetual reference feeds live`,
      };
      return this.markStaleness(maxStaleSeconds);
    }

    // Secondary live fallback: CoinGecko simple price + OHLC-compatible tick update
    const cgStart = Date.now();
    const cgSuccess = await this.fetchCoinGeckoFallback();
    if (cgSuccess.length > 0) {
      for (const snap of cgSuccess) {
        this.cache.set(snap.symbol, snap);
      }
      this.lastFetchAt = Date.now();
      this.lastHealth = {
        id: 'market_data',
        name: 'Live Market Feeds (CoinGecko Failover)',
        category: 'MARKET_DATA',
        status: 'DEGRADED',
        latencyMs: Date.now() - cgStart,
        lastCheckedAt: this.lastFetchAt,
        reliabilityScore: 0.78,
        endpoint: 'https://api.coingecko.com',
        message: 'Running on CoinGecko failover feed',
      };
      return this.markStaleness(maxStaleSeconds);
    }

    // Tertiary fallback: Pyth Hermes public price feeds
    const pythSuccess = await this.fetchPythFallback();
    if (pythSuccess.length > 0) {
      for (const snap of pythSuccess) {
        this.cache.set(snap.symbol, snap);
      }
      this.lastFetchAt = Date.now();
      this.lastHealth = {
        id: 'market_data',
        name: 'Live Market Feeds (Pyth Hermes Oracle)',
        category: 'MARKET_DATA',
        status: 'DEGRADED',
        latencyMs: Date.now() - start,
        lastCheckedAt: this.lastFetchAt,
        reliabilityScore: 0.91,
        endpoint: 'https://hermes.pyth.network',
        message: 'Running on Pyth Hermes oracle failover',
      };
      return this.markStaleness(maxStaleSeconds);
    }

    this.lastHealth = {
      id: 'market_data',
      name: 'Live Market Feeds',
      category: 'MARKET_DATA',
      status: 'DOWN',
      latencyMs: Date.now() - start,
      lastCheckedAt: Date.now(),
      reliabilityScore: 0,
      endpoint: 'https://api.binance.com',
      message: 'All external live market feeds unreachable — stale-data guard active',
    };

    return this.markStaleness(maxStaleSeconds);
  }

  private markStaleness(maxStaleSeconds: number): MarketSnapshot[] {
    const now = Date.now();
    const out: MarketSnapshot[] = [];
    for (const snap of this.cache.values()) {
      const updated: MarketSnapshot = {
        ...snap,
        stale: (now - snap.timestamp) / 1000 > maxStaleSeconds,
      };
      this.cache.set(snap.symbol, updated);
      out.push(updated);
    }
    return out;
  }

  private async fetchBinanceMarket(symbol: MarketSymbol): Promise<MarketSnapshot | null> {
    const pair = BINANCE_SYMBOLS[symbol];
    try {
      const [tickerRes, klineRes] = await Promise.all([
        fetch(`https://api.binance.com/api/v3/ticker/24hr?symbol=${pair}`, {
          signal: AbortSignal.timeout(4500),
        }),
        fetch(`https://api.binance.com/api/v3/klines?symbol=${pair}&interval=15m&limit=64`, {
          signal: AbortSignal.timeout(4500),
        }),
      ]);
      if (!tickerRes.ok || !klineRes.ok) return null;

      const ticker = (await tickerRes.json()) as {
        lastPrice: string;
        priceChangePercent: string;
        highPrice: string;
        lowPrice: string;
        quoteVolume: string;
        bidPrice?: string;
        askPrice?: string;
      };
      const rawKlines = (await klineRes.json()) as Array<
        [number, string, string, string, string, string, ...unknown[]]
      >;
      if (!Array.isArray(rawKlines) || rawKlines.length < 15) return null;

      const candles: CandlePoint[] = rawKlines.map((k) => ({
        time: Number(k[0]),
        open: Number(k[1]),
        high: Number(k[2]),
        low: Number(k[3]),
        close: Number(k[4]),
        volume: Number(k[5]),
      }));

      const price = Number(ticker.lastPrice);
      const bid = Number(ticker.bidPrice || price);
      const ask = Number(ticker.askPrice || price);
      const spreadBps = price > 0 && ask >= bid ? ((ask - bid) / price) * 10000 : 1.5;

      const recent = candles.slice(-20);
      const avgRangePct =
        recent.reduce((acc, c) => acc + ((c.high - c.low) / Math.max(1e-9, c.close)) * 100, 0) /
        recent.length;

      return {
        symbol,
        price,
        change24hPct: Number(ticker.priceChangePercent),
        high24h: Number(ticker.highPrice),
        low24h: Number(ticker.lowPrice),
        volume24hUsd: Number(ticker.quoteVolume),
        liquidityUsd: JLP_LIQUIDITY_USD[symbol],
        openInterestUsd: null,
        fundingRateHourlyBps: FUNDING_BASE_HOURLY_BPS[symbol],
        volatilityPct: Number(avgRangePct.toFixed(3)),
        spreadBps: Number(Math.max(0.4, spreadBps).toFixed(2)),
        source: 'Binance Spot/Klines',
        sourceReliability: 0.96,
        timestamp: Date.now(),
        stale: false,
        candles,
      };
    } catch {
      return null;
    }
  }

  private async fetchCoinGeckoFallback(): Promise<MarketSnapshot[]> {
    try {
      const ids = Object.values(COINGECKO_IDS).join(',');
      const res = await fetch(
        `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true`,
        { signal: AbortSignal.timeout(5000) },
      );
      if (!res.ok) return [];
      const data = (await res.json()) as Record<
        string,
        { usd?: number; usd_24h_change?: number; usd_24h_vol?: number }
      >;
      const now = Date.now();
      const out: MarketSnapshot[] = [];
      for (const symbol of ['SOL-PERP', 'BTC-PERP', 'ETH-PERP'] as MarketSymbol[]) {
        const row = data[COINGECKO_IDS[symbol]];
        if (!row?.usd) continue;
        const existing = this.cache.get(symbol);
        const prevCandles = existing?.candles ? [...existing.candles] : [];
        const price = row.usd;
        if (prevCandles.length > 0) {
          const last = prevCandles[prevCandles.length - 1];
          prevCandles[prevCandles.length - 1] = {
            ...last,
            high: Math.max(last.high, price),
            low: Math.min(last.low, price),
            close: price,
          };
        } else {
          prevCandles.push({
            time: now,
            open: price,
            high: price,
            low: price,
            close: price,
            volume: 0,
          });
        }
        out.push({
          symbol,
          price,
          change24hPct: Number((row.usd_24h_change ?? 0).toFixed(2)),
          high24h: existing?.high24h ?? price,
          low24h: existing?.low24h ?? price,
          volume24hUsd: Number(row.usd_24h_vol ?? 0),
          liquidityUsd: JLP_LIQUIDITY_USD[symbol],
          openInterestUsd: null,
          fundingRateHourlyBps: FUNDING_BASE_HOURLY_BPS[symbol],
          volatilityPct: existing?.volatilityPct ?? 0.65,
          spreadBps: 2.2,
          source: 'CoinGecko Live',
          sourceReliability: 0.78,
          timestamp: now,
          stale: false,
          candles: prevCandles,
        });
      }
      return out;
    } catch {
      return [];
    }
  }

  private async fetchPythFallback(): Promise<MarketSnapshot[]> {
    const ids: Array<{ symbol: MarketSymbol; id: string }> = [
      { symbol: 'SOL-PERP', id: 'ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d' },
      { symbol: 'BTC-PERP', id: 'e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43' },
      { symbol: 'ETH-PERP', id: 'ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace' },
    ];
    try {
      const qs = ids.map((i) => `ids[]=0x${i.id}`).join('&');
      const res = await fetch(`https://hermes.pyth.network/v2/updates/price/latest?${qs}`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        parsed?: Array<{ id: string; price: { price: string; expo: number; publish_time: number } }>;
      };
      if (!Array.isArray(data.parsed)) return [];
      const out: MarketSnapshot[] = [];
      for (const item of ids) {
        const match = data.parsed.find((p) => p.id.toLowerCase() === item.id);
        if (!match) continue;
        const price = Number(match.price.price) * 10 ** match.price.expo;
        const existing = this.cache.get(item.symbol);
        const ts = match.price.publish_time * 1000;
        out.push({
          symbol: item.symbol,
          price: Number(price.toFixed(4)),
          change24hPct: existing?.change24hPct ?? 0,
          high24h: existing?.high24h ?? price,
          low24h: existing?.low24h ?? price,
          volume24hUsd: existing?.volume24hUsd ?? 0,
          liquidityUsd: JLP_LIQUIDITY_USD[item.symbol],
          openInterestUsd: null,
          fundingRateHourlyBps: FUNDING_BASE_HOURLY_BPS[item.symbol],
          volatilityPct: existing?.volatilityPct ?? 0.65,
          spreadBps: 1.5,
          source: 'Pyth Hermes Oracle',
          sourceReliability: 0.91,
          timestamp: ts,
          stale: false,
          candles: existing?.candles ?? [
            { time: ts, open: price, high: price, low: price, close: price, volume: 0 },
          ],
        });
      }
      return out;
    } catch {
      return [];
    }
  }
}
