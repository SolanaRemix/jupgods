import bs58 from 'bs58';
import type { ConnectedUserWallet } from '../../shared/types.ts';
import { api } from './api.ts';

interface InjectedSolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  publicKey?: { toBase58(): string; toString(): string };
  connect: () => Promise<{ publicKey: { toBase58(): string; toString(): string } }>;
  disconnect?: () => Promise<void>;
  signMessage?: (message: Uint8Array, encoding?: string) => Promise<{ signature: Uint8Array } | Uint8Array>;
}

declare global {
  interface Window {
    solana?: InjectedSolanaProvider;
    solflare?: InjectedSolanaProvider;
    backpack?: { solana?: InjectedSolanaProvider };
  }
}

export function detectInstalledProviders(): Array<{
  id: 'PHANTOM' | 'SOLFLARE' | 'BACKPACK';
  label: string;
  available: boolean;
}> {
  return [
    { id: 'PHANTOM', label: 'Phantom', available: Boolean(window.solana?.isPhantom) },
    { id: 'SOLFLARE', label: 'Solflare', available: Boolean(window.solflare?.isSolflare) },
    { id: 'BACKPACK', label: 'Backpack', available: Boolean(window.backpack?.solana) },
  ];
}

export async function connectAndVerifyWallet(
  preferred: 'PHANTOM' | 'SOLFLARE' | 'BACKPACK',
): Promise<ConnectedUserWallet> {
  let provider: InjectedSolanaProvider | undefined;
  if (preferred === 'PHANTOM') provider = window.solana;
  else if (preferred === 'SOLFLARE') provider = window.solflare;
  else provider = window.backpack?.solana;

  if (!provider) {
    throw new Error(
      `${preferred === 'PHANTOM' ? 'Phantom' : preferred === 'SOLFLARE' ? 'Solflare' : 'Backpack'} browser extension not detected in this viewport. You can still inspect live balances or create an isolated server vault below.`,
    );
  }

  const resp = await provider.connect();
  const publicKey = resp.publicKey?.toBase58?.() || resp.publicKey?.toString?.();
  if (!publicKey) throw new Error('Wallet did not return a public key.');

  let verified = false;
  if (typeof provider.signMessage === 'function') {
    const challenge = `JUPITER GODS V1.0.0 authentication\nWallet: ${publicKey}\nTimestamp: ${new Date().toISOString()}`;
    const bytes = new TextEncoder().encode(challenge);
    const signed = await provider.signMessage(bytes, 'utf8');
    const sigBytes = signed instanceof Uint8Array ? signed : signed.signature;
    const signatureBase58 = bs58.encode(sigBytes);
    const check = await api.verifyWallet({ publicKey, message: challenge, signatureBase58 });
    verified = check.verified;
  }

  const balResp = await api.getWalletBalance(publicKey).catch(() => ({ solBalance: null }));
  return {
    publicKey,
    provider: preferred,
    verified,
    verifiedAt: Date.now(),
    solBalance: balResp.solBalance,
  };
}
