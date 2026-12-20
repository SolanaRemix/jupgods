import type { CandlePoint, MarketSnapshot, MarketSymbol, ProviderHealth } from '../shared/types.ts';

const COINBASE_PRODUCTS: Record<MarketSymbol, string> = {
  'SOL-PERP': 'SOL-USD',
  'BTC-PERP': 'BTC-USD',
  'ETH-PERP': 'ETH-USD',
};

const BINANCE_US_SYMBOLS: Record<MarketSymbol, string> = {
  'SOL-PERP': 'SOLUSDT',
  'BTC-PERP': 'BTCUSDT',
  'ETH-PERP': 'ETHUSDT',
};

const JUPITER_MINTS: Record<MarketSymbol, string> = {
  'SOL-PERP': 'So11111111111111111111111111111111111111112',
  'BTC-PERP': '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh',
  'ETH-PERP': '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs',
};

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
    name: 'Live Market Feeds (Coinbase / Jupiter / Binance.US)',
    category: 'MARKET_DATA',
    status: 'DEGRADED',
    latencyMs: null,
    lastCheckedAt: Date.now(),
    reliabilityScore: 0,
    endpoint: 'https://api.exchange.coinbase.com',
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

    // 1. Primary: Coinbase Exchange (US-legal, fast 15m OHLC + 24h stats)
    const cbResults = await Promise.all(
      symbols.map((symbol) => this.fetchCoinbaseMarket(symbol)),
    );
    const cbSuccesses = cbResults.filter((r): r is MarketSnapshot => r !== null);
    if (cbSuccesses.length > 0) {
      for (const snap of cbSuccesses) {
        this.cache.set(snap.symbol, snap);
      }
      this.lastFetchAt = Date.now();
      this.lastHealth = {
        id: 'market_data',
        name: 'Live Market Feeds (Coinbase Spot/OHLC)',
        category: 'MARKET_DATA',
        status: cbSuccesses.length === 3 ? 'HEALTHY' : 'DEGRADED',
        latencyMs: Date.now() - start,
        lastCheckedAt: this.lastFetchAt,
        reliabilityScore: cbSuccesses.length === 3 ? 0.97 : 0.78,
        endpoint: 'https://api.exchange.coinbase.com',
        message: `${cbSuccesses.length}/3 perpetual reference feeds live`,
      };
      return this.markStaleness(maxStaleSeconds);
    }

    // 2. Failover: Binance.US (15m klines + 24h ticker)
    const bnStart = Date.now();
    const bnResults = await Promise.all(
      symbols.map((symbol) => this.fetchBinanceUsMarket(symbol)),
    );
    const bnSuccesses = bnResults.filter((r): r is MarketSnapshot => r !== null);
    if (bnSuccesses.length > 0) {
      for (const snap of bnSuccesses) {
        this.cache.set(snap.symbol, snap);
      }
      this.lastFetchAt = Date.now();
      this.lastHealth = {
        id: 'market_data',
        name: 'Live Market Feeds (Binance.US Failover)',
        category: 'MARKET_DATA',
        status: bnSuccesses.length === 3 ? 'HEALTHY' : 'DEGRADED',
        latencyMs: Date.now() - bnStart,
        lastCheckedAt: this.lastFetchAt,
        reliabilityScore: 0.93,
        endpoint: 'https://api.binance.us',
        message: `${bnSuccesses.length}/3 live via Binance.US failover`,
      };
      return this.markStaleness(maxStaleSeconds);
    }

    // 3. Tertiary failover: Jupiter Lite Price API v3 (Solana-native prices)
    const jupStart = Date.now();
    const jupSuccess = await this.fetchJupiterLiteFallback();
    if (jupSuccess.length > 0) {
      for (const snap of jupSuccess) {
        this.cache.set(snap.symbol, snap);
      }
      this.lastFetchAt = Date.now();
      this.lastHealth = {
        id: 'market_data',
        name: 'Live Market Feeds (Jupiter Price API v3)',
        category: 'MARKET_DATA',
        status: 'DEGRADED',
        latencyMs: Date.now() - jupStart,
        lastCheckedAt: this.lastFetchAt,
        reliabilityScore: 0.92,
        endpoint: 'https://lite-api.jup.ag',
        message: `${jupSuccess.length}/3 live via Jupiter Price API v3`,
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
      endpoint: 'https://api.exchange.coinbase.com',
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

  private async fetchCoinbaseMarket(symbol: MarketSymbol): Promise<MarketSnapshot | null> {
    const product = COINBASE_PRODUCTS[symbol];
    const headers = { 'User-Agent': 'jupiter-gods-terminal/1.0' };
    try {
      const [statsRes, candlesRes] = await Promise.all([
        fetch(`https://api.exchange.coinbase.com/products/${product}/stats`, {
          headers,
          signal: AbortSignal.timeout(5000),
        }),
        fetch(`https://api.exchange.coinbase.com/products/${product}/candles?granularity=900`, {
          headers,
          signal: AbortSignal.timeout(5000),
        }),
      ]);
      if (!statsRes.ok || !candlesRes.ok) return null;

      const stats = (await statsRes.json()) as {
        open: string;
        high: string;
        low: string;
        last: string;
        volume: string;
      };
      // Coinbase candles format: [time_sec, low, high, open, close, volume] descending
      const rawCandles = (await candlesRes.json()) as Array<
        [number, number, number, number, number, number]
      >;
      if (!Array.isArray(rawCandles) || rawCandles.length < 15) return null;

      const candles: CandlePoint[] = rawCandles
        .slice(0, 64)
        .reverse()
        .map((c) => ({
          time: Number(c[0]) * 1000,
          low: Number(c[1]),
          high: Number(c[2]),
          open: Number(c[3]),
          close: Number(c[4]),
          volume: Number(c[5]),
        }));

      const price = Number(stats.last);
      const open = Number(stats.open);
      const change24hPct = open > 0 ? ((price - open) / open) * 100 : 0;
      const baseVol = Number(stats.volume);
      const recent = candles.slice(-20);
      const avgRangePct =
        recent.reduce((acc, c) => acc + ((c.high - c.low) / Math.max(1e-9, c.close)) * 100, 0) /
        recent.length;

      return {
        symbol,
        price,
        change24hPct: Number(change24hPct.toFixed(2)),
        high24h: Number(stats.high),
        low24h: Number(stats.low),
        volume24hUsd: Number((baseVol * price).toFixed(2)),
        liquidityUsd: JLP_LIQUIDITY_USD[symbol],
        openInterestUsd: null,
        fundingRateHourlyBps: FUNDING_BASE_HOURLY_BPS[symbol],
        volatilityPct: Number(avgRangePct.toFixed(3)),
        spreadBps: 1.2,
        source: 'Coinbase Live OHLC',
        sourceReliability: 0.97,
        timestamp: Date.now(),
        stale: false,
        candles,
      };
    } catch {
      return null;
    }
  }

  private async fetchBinanceUsMarket(symbol: MarketSymbol): Promise<MarketSnapshot | null> {
    const pair = BINANCE_US_SYMBOLS[symbol];
    try {
      const [tickerRes, klineRes] = await Promise.all([
        fetch(`https://api.binance.us/api/v3/ticker/24hr?symbol=${pair}`, {
          signal: AbortSignal.timeout(5000),
        }),
        fetch(`https://api.binance.us/api/v3/klines?symbol=${pair}&interval=15m&limit=64`, {
          signal: AbortSignal.timeout(5000),
        }),
      ]);
      if (!tickerRes.ok || !klineRes.ok) return null;

      const ticker = (await tickerRes.json()) as {
        lastPrice: string;
        priceChangePercent: string;
        highPrice: string;
        lowPrice: string;
        quoteVolume: string;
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
        spreadBps: 1.5,
        source: 'Binance.US Live',
        sourceReliability: 0.93,
        timestamp: Date.now(),
        stale: false,
        candles,
      };
    } catch {
      return null;
    }
  }

  private async fetchJupiterLiteFallback(): Promise<MarketSnapshot[]> {
    try {
      const ids = Object.values(JUPITER_MINTS).join(',');
      const res = await fetch(`https://lite-api.jup.ag/price/v3?ids=${ids}`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return [];
      const data = (await res.json()) as Record<
        string,
        { usdPrice?: number; liquidity?: number; priceChange24h?: number }
      >;
      const now = Date.now();
      const out: MarketSnapshot[] = [];
      for (const symbol of ['SOL-PERP', 'BTC-PERP', 'ETH-PERP'] as MarketSymbol[]) {
        const row = data[JUPITER_MINTS[symbol]];
        if (!row?.usdPrice) continue;
        const existing = this.cache.get(symbol);
        const price = Number(row.usdPrice);
        const candles = existing?.candles ? [...existing.candles] : [];
        if (candles.length > 0) {
          const last = candles[candles.length - 1];
          candles[candles.length - 1] = {
            ...last,
            high: Math.max(last.high, price),
            low: Math.min(last.low, price),
            close: price,
          };
        } else {
          candles.push({ time: now, open: price, high: price, low: price, close: price, volume: 0 });
        }
        out.push({
          symbol,
          price,
          change24hPct: Number((row.priceChange24h ?? 0).toFixed(2)),
          high24h: existing?.high24h ?? price,
          low24h: existing?.low24h ?? price,
          volume24hUsd: existing?.volume24hUsd ?? 0,
          liquidityUsd: Number(row.liquidity ?? JLP_LIQUIDITY_USD[symbol]),
          openInterestUsd: null,
          fundingRateHourlyBps: FUNDING_BASE_HOURLY_BPS[symbol],
          volatilityPct: existing?.volatilityPct ?? 0.65,
          spreadBps: 1.5,
          source: 'Jupiter Price API v3',
          sourceReliability: 0.92,
          timestamp: now,
          stale: false,
          candles,
        });
      }
      return out;
    } catch {
      return [];
    }
  }
}
