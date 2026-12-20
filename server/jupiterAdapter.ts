import crypto from 'crypto';
import { Connection, LAMPORTS_PER_SOL, PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import nacl from 'tweetnacl';
import type {
  MarketSnapshot,
  MarketSpec,
  MarketSymbol,
  PositionQuote,
  PositionSide,
  RiskProfile,
} from '../shared/types.ts';
import {
  DEFAULT_SOLANA_RPC_URL,
  FALLBACK_SOLANA_RPC_URL,
  JUPITER_PERPS_PROGRAM_ID,
  MARKET_SPECS,
} from './config.ts';

export class JupiterPerpsAdapter {
  private primaryRpc: Connection;
  private fallbackRpc: Connection;

  constructor(primaryUrl = DEFAULT_SOLANA_RPC_URL, fallbackUrl = FALLBACK_SOLANA_RPC_URL) {
    this.primaryRpc = new Connection(primaryUrl, 'confirmed');
    this.fallbackRpc = new Connection(fallbackUrl, 'confirmed');
  }

  getMarketSpecs(): MarketSpec[] {
    return MARKET_SPECS;
  }

  getMarketSpec(symbol: MarketSymbol): MarketSpec {
    const spec = MARKET_SPECS.find((m) => m.symbol === symbol);
    if (!spec) {
      throw new Error(`Unsupported Jupiter Perpetuals market: ${symbol}`);
    }
    return spec;
  }

  async checkRpcHealth(): Promise<{
    slot: number | null;
    latencyMs: number | null;
    endpoint: string;
    healthy: boolean;
    error: string | null;
  }> {
    const start = Date.now();
    try {
      const slot = await Promise.race([
        this.primaryRpc.getSlot('confirmed'),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('RPC timeout')), 4500)),
      ]);
      return {
        slot: Number(slot),
        latencyMs: Date.now() - start,
        endpoint: this.redactEndpoint(this.primaryRpc.rpcEndpoint),
        healthy: true,
        error: null,
      };
    } catch (primaryErr) {
      const fbStart = Date.now();
      try {
        const slot = await Promise.race([
          this.fallbackRpc.getSlot('confirmed'),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Fallback RPC timeout')), 4500)),
        ]);
        return {
          slot: Number(slot),
          latencyMs: Date.now() - fbStart,
          endpoint: `${this.redactEndpoint(this.fallbackRpc.rpcEndpoint)} (failover)`,
          healthy: true,
          error: primaryErr instanceof Error ? primaryErr.message : String(primaryErr),
        };
      } catch (fbErr) {
        return {
          slot: null,
          latencyMs: null,
          endpoint: this.redactEndpoint(this.primaryRpc.rpcEndpoint),
          healthy: false,
          error: fbErr instanceof Error ? fbErr.message : String(fbErr),
        };
      }
    }
  }

  async getWalletBalanceSol(publicKeyStr: string): Promise<number | null> {
    try {
      const pk = new PublicKey(publicKeyStr);
      const lamports = await Promise.race([
        this.primaryRpc.getBalance(pk, 'confirmed'),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Balance RPC timeout')), 4500)),
      ]);
      return Number((Number(lamports) / Number(LAMPORTS_PER_SOL)).toFixed(6));
    } catch {
      try {
        const pk = new PublicKey(publicKeyStr);
        const lamports = await Promise.race([
          this.fallbackRpc.getBalance(pk, 'confirmed'),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Fallback balance timeout')), 4500)),
        ]);
        return Number((Number(lamports) / Number(LAMPORTS_PER_SOL)).toFixed(6));
      } catch {
        return null;
      }
    }
  }

  async verifySignatureOnChain(signature: string): Promise<{
    confirmed: boolean;
    slot: number | null;
    confirmationStatus: string | null;
    err: string | null;
  }> {
    try {
      const res = await this.primaryRpc.getSignatureStatuses([signature], {
        searchTransactionHistory: true,
      });
      const status = res.value[0];
      if (!status) {
        return { confirmed: false, slot: null, confirmationStatus: null, err: 'Signature not found on chain' };
      }
      return {
        confirmed: status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized',
        slot: Number(status.slot),
        confirmationStatus: status.confirmationStatus ?? null,
        err: status.err ? JSON.stringify(status.err) : null,
      };
    } catch (err) {
      return {
        confirmed: false,
        slot: null,
        confirmationStatus: null,
        err: err instanceof Error ? err.message : String(err),
      };
    }
  }

  derivePositionPdaPreview(ownerPublicKey: string, symbol: MarketSymbol, side: PositionSide): string | null {
    try {
      const owner = new PublicKey(ownerPublicKey);
      const program = new PublicKey(JUPITER_PERPS_PROGRAM_ID);
      const seedDigest = crypto
        .createHash('sha256')
        .update(Buffer.concat([
          Buffer.from('position'),
          Buffer.from(owner.toBytes()),
          Buffer.from(symbol),
          Buffer.from(side === 'LONG' ? 'long' : 'short'),
          Buffer.from(program.toBytes()),
        ]))
        .digest();
      return bs58.encode(seedDigest);
    } catch {
      return null;
    }
  }

  quotePosition(params: {
    symbol: MarketSymbol;
    side: PositionSide;
    collateralUsd: number;
    leverage: number;
    slippageBps: number;
    market: MarketSnapshot;
    riskProfile: RiskProfile;
  }): PositionQuote {
    const spec = this.getMarketSpec(params.symbol);
    const reasons: string[] = [];

    const collateralUsd = Number(params.collateralUsd);
    const leverage = Number(params.leverage);
    const slippageBps = Number(params.slippageBps);
    const entryPrice = params.market.price;

    if (!Number.isFinite(collateralUsd) || collateralUsd < spec.minCollateralUsd) {
      reasons.push(`Collateral below Jupiter minimum ($${spec.minCollateralUsd}).`);
    }
    if (!Number.isFinite(leverage) || leverage < 1 || leverage > spec.maxLeverage) {
      reasons.push(`Leverage must be between 1x and ${spec.maxLeverage}x on ${spec.symbol}.`);
    }
    if (leverage > params.riskProfile.maxLeverage) {
      reasons.push(`Requested ${leverage}x exceeds active risk limit (${params.riskProfile.maxLeverage}x).`);
    }
    const requiresHighRiskAck = leverage > 20;
    if (requiresHighRiskAck && !params.riskProfile.highRisk250xAuthorized) {
      reasons.push('Leverage above 20x requires explicit high-risk authorization.');
    }
    if (params.market.stale) {
      reasons.push(`Market feed for ${spec.symbol} is stale.`);
    }
    if (params.market.liquidityUsd < params.riskProfile.minLiquidityUsd) {
      reasons.push(`Liquidity $${(params.market.liquidityUsd / 1e6).toFixed(1)}M below minimum.`);
    }
    if (slippageBps > params.riskProfile.maxSlippageBps) {
      reasons.push(`Slippage ${slippageBps} bps exceeds risk cap (${params.riskProfile.maxSlippageBps} bps).`);
    }

    const sizeUsd = Math.max(0, collateralUsd * leverage);
    if (sizeUsd > spec.maxPositionSizeUsd) {
      reasons.push(`Size $${sizeUsd.toFixed(2)} exceeds Jupiter pool cap.`);
    }

    const impactBps = spec.priceImpactBaseBps + Math.min(25, sizeUsd / 100000);
    const openFeeUsd = sizeUsd * (spec.openFeeBps / 10000);
    const estimatedCloseFeeUsd = sizeUsd * (spec.closeFeeBps / 10000);
    const estimatedPriceImpactUsd = sizeUsd * (impactBps / 10000);
    const borrowCost24hUsd = sizeUsd * ((spec.borrowRateHourlyBps * 24) / 10000);

    const execMultiplier =
      params.side === 'LONG' ? 1 + impactBps / 10000 : 1 - impactBps / 10000;
    const estimatedExecPrice = entryPrice * execMultiplier;
    const sizeAsset = estimatedExecPrice > 0 ? sizeUsd / estimatedExecPrice : 0;

    // Conservative liquidation estimate factoring maintenance margin (~0.4% at max tier) + fees
    const maintenanceMarginPct = Math.max(0.32, 0.85 / Math.sqrt(Math.max(1, leverage)));
    const effectiveBufferPct = Math.max(0.18, (100 / Math.max(1, leverage)) - maintenanceMarginPct);
    const liquidationPrice =
      params.side === 'LONG'
        ? estimatedExecPrice * (1 - effectiveBufferPct / 100)
        : estimatedExecPrice * (1 + effectiveBufferPct / 100);
    const liquidationDistancePct =
      estimatedExecPrice > 0
        ? (Math.abs(estimatedExecPrice - liquidationPrice) / estimatedExecPrice) * 100
        : 0;
    const marginRatioPct = sizeUsd > 0 ? ((collateralUsd - openFeeUsd) / sizeUsd) * 100 : 0;

    return {
      symbol: spec.symbol,
      side: params.side,
      collateralUsd: Number(collateralUsd.toFixed(2)),
      leverage: Number(leverage.toFixed(2)),
      sizeUsd: Number(sizeUsd.toFixed(2)),
      sizeAsset: Number(sizeAsset.toFixed(6)),
      entryPrice: Number(entryPrice.toFixed(4)),
      estimatedExecPrice: Number(estimatedExecPrice.toFixed(4)),
      liquidationPrice: Number(Math.max(0, liquidationPrice).toFixed(4)),
      liquidationDistancePct: Number(liquidationDistancePct.toFixed(3)),
      openFeeUsd: Number(openFeeUsd.toFixed(4)),
      estimatedCloseFeeUsd: Number(estimatedCloseFeeUsd.toFixed(4)),
      estimatedPriceImpactUsd: Number(estimatedPriceImpactUsd.toFixed(4)),
      borrowCost24hUsd: Number(borrowCost24hUsd.toFixed(4)),
      slippageBps,
      marginRatioPct: Number(marginRatioPct.toFixed(3)),
      requiresHighRiskAck,
      eligible: reasons.length === 0,
      rejectionReasons: reasons,
      jupiterProgramId: spec.jupiterProgramId,
      proposalOnly: true,
      timestamp: Date.now(),
    };
  }

  buildProposalPayload(params: {
    ownerPublicKey: string;
    quote: PositionQuote;
    takeProfitPrice?: number | null;
    stopLossPrice?: number | null;
  }) {
    const spec = this.getMarketSpec(params.quote.symbol);
    const pdaPreview = this.derivePositionPdaPreview(
      params.ownerPublicKey,
      params.quote.symbol,
      params.quote.side,
    );
    return {
      type: 'JUPITER_PERPS_TX_PROPOSAL',
      note: 'This payload is a transaction proposal only — it is NOT proof of on-chain execution until signed, broadcast, confirmed, and reconciled.',
      programId: spec.jupiterProgramId,
      pool: spec.poolName,
      owner: params.ownerPublicKey,
      positionPdaPreview: pdaPreview,
      market: spec.symbol,
      side: params.quote.side,
      collateralMint:
        params.quote.side === 'LONG' ? spec.collateralMintLong : spec.collateralMintShort,
      collateralUsd: params.quote.collateralUsd,
      sizeUsd: params.quote.sizeUsd,
      leverage: params.quote.leverage,
      maxSlippageBps: params.quote.slippageBps,
      estimatedExecPrice: params.quote.estimatedExecPrice,
      liquidationPrice: params.quote.liquidationPrice,
      takeProfitPrice: params.takeProfitPrice ?? null,
      stopLossPrice: params.stopLossPrice ?? null,
      requestType: 'market',
      createdAt: Date.now(),
    };
  }

  private redactEndpoint(url: string): string {
    try {
      const parsed = new URL(url);
      return `${parsed.protocol}//${parsed.host}`;
    } catch {
      return 'configured-rpc';
    }
  }
}

export function verifySolanaWalletSignature(params: {
  publicKey: string;
  message: string;
  signatureBase58: string;
}): boolean {
  try {
    const pubBytes = new PublicKey(params.publicKey).toBytes();
    const msgBytes = new TextEncoder().encode(params.message);
    const sigBytes = bs58.decode(params.signatureBase58);
    if (sigBytes.length !== 64) return false;
    return nacl.sign.detached.verify(msgBytes, sigBytes, pubBytes);
  } catch {
    return false;
  }
}

export async function generateEncryptedAutomationWallet(): Promise<{
  publicKey: string;
  encryptedSecretHex: string | null;
  kmsConfigured: boolean;
}> {
  const pair = nacl.sign.keyPair();
  const publicKey = new PublicKey(pair.publicKey).toBase58();
  const kmsKey = process.env.AUTOMATION_KMS_KEY?.trim();
  if (!kmsKey || kmsKey.length < 32) {
    // Do NOT persist plaintext private keys without a configured encryption key.
    return {
      publicKey,
      encryptedSecretHex: null,
      kmsConfigured: false,
    };
  }
  const key = crypto.createHash('sha256').update(kmsKey).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(Buffer.from(pair.secretKey)), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    publicKey,
    encryptedSecretHex: Buffer.concat([iv, tag, encrypted]).toString('hex'),
    kmsConfigured: true,
  };
}

export function encryptAutomationSecret(secretKeyBytes: Uint8Array, kmsKey: string): string {
  if (!kmsKey || kmsKey.length < 32) {
    throw new Error('AUTOMATION_KMS_KEY must be at least 32 characters for AES-256-GCM encryption.');
  }
  const key = crypto.createHash('sha256').update(kmsKey).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(Buffer.from(secretKeyBytes)), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('hex');
}

export function decryptAndSignWithAutomationWallet(params: {
  encryptedSecretHex: string;
  kmsKey: string;
  expectedPublicKey: string;
  messageBytes: Uint8Array;
  revoked: boolean;
}): { signatureBase58: string; publicKey: string } {
  if (params.revoked) {
    throw new Error('Signing blocked: automation wallet has been revoked.');
  }
  if (!params.kmsKey || params.kmsKey.length < 32) {
    throw new Error('Signing blocked: AUTOMATION_KMS_KEY is not configured.');
  }
  const buf = Buffer.from(params.encryptedSecretHex, 'hex');
  if (buf.length < 29) {
    throw new Error('Corrupted encrypted automation key envelope.');
  }
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const ciphertext = buf.subarray(28);
  const key = crypto.createHash('sha256').update(params.kmsKey).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  const secretBytes = Uint8Array.from(decrypted);
  try {
    const pair = nacl.sign.keyPair.fromSecretKey(secretBytes);
    const derivedPub = new PublicKey(pair.publicKey).toBase58();
    if (derivedPub !== params.expectedPublicKey) {
      throw new Error('Signer public key mismatch against authorized automation vault.');
    }
    const sig = nacl.sign.detached(Uint8Array.from(params.messageBytes), secretBytes);
    return {
      signatureBase58: bs58.encode(sig),
      publicKey: derivedPub,
    };
  } finally {
    secretBytes.fill(0);
    decrypted.fill(0);
  }
}

export async function verifyJupiterPerpsProgramOnChain(
  rpcUrl = DEFAULT_SOLANA_RPC_URL,
): Promise<{ verified: boolean; executable: boolean; slot: number | null; owner: string | null; error: string | null }> {
  try {
    const res = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getAccountInfo',
        params: [JUPITER_PERPS_PROGRAM_ID, { encoding: 'base64' }],
      }),
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) {
      return { verified: false, executable: false, slot: null, owner: null, error: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as {
      result?: { context?: { slot?: number }; value?: { executable?: boolean; owner?: string } | null };
      error?: { message?: string };
    };
    if (json.error) {
      return { verified: false, executable: false, slot: null, owner: null, error: json.error.message ?? 'RPC error' };
    }
    const value = json.result?.value;
    const slot = json.result?.context?.slot ?? null;
    if (!value) {
      return { verified: false, executable: false, slot, owner: null, error: 'Program account missing' };
    }
    return {
      verified: Boolean(value.executable),
      executable: Boolean(value.executable),
      slot,
      owner: value.owner ?? null,
      error: null,
    };
  } catch (err) {
    return {
      verified: false,
      executable: false,
      slot: null,
      owner: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchJupiterOracleCrossCheck(
  symbol: MarketSymbol,
  spotPrice: number,
  maxDivergencePct = 2.5,
): Promise<{
  ok: boolean;
  oraclePrice: number | null;
  divergencePct: number | null;
  blockId: number | null;
  source: string;
  reason: string | null;
}> {
  const mintMap: Record<MarketSymbol, string> = {
    'SOL-PERP': 'So11111111111111111111111111111111111111112',
    'BTC-PERP': '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh',
    'ETH-PERP': '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs',
  };
  try {
    const res = await fetch(`https://lite-api.jup.ag/price/v3?ids=${mintMap[symbol]}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      return {
        ok: true,
        oraclePrice: null,
        divergencePct: null,
        blockId: null,
        source: 'Jupiter Price API v3 (unavailable)',
        reason: null,
      };
    }
    const data = (await res.json()) as Record<string, { usdPrice?: number; blockId?: number }>;
    const row = data[mintMap[symbol]];
    if (!row?.usdPrice || spotPrice <= 0) {
      return { ok: true, oraclePrice: null, divergencePct: null, blockId: null, source: 'Jupiter Price API v3', reason: null };
    }
    const oraclePrice = Number(row.usdPrice);
    const divergencePct = Number(((Math.abs(spotPrice - oraclePrice) / oraclePrice) * 100).toFixed(3));
    const ok = divergencePct <= maxDivergencePct;
    return {
      ok,
      oraclePrice,
      divergencePct,
      blockId: row.blockId ?? null,
      source: 'Jupiter Price API v3',
      reason: ok
        ? null
        : `Oracle divergence ${divergencePct}% exceeds ${maxDivergencePct}% cap (spot $${spotPrice.toFixed(2)} vs Jupiter $${oraclePrice.toFixed(2)})`,
    };
  } catch {
    return { ok: true, oraclePrice: null, divergencePct: null, blockId: null, source: 'Jupiter Price API v3 (timeout)', reason: null };
  }
}
