import {
  PublicKey,
  SystemProgram,
  Transaction,
  type Connection,
} from "@solana/web3.js";
import { confirmClaimSignature } from "./confirmSig";

/** Maintainer wallet. Validated at module load. Never from URL or user input. */
export const TIP_RECIPIENT_ADDRESS = "AgFLWLonL9awuoN5KpNBnMF6iPNAJ9dKwHA6ugq3fS6j";
export const TIP_RECIPIENT = new PublicKey(TIP_RECIPIENT_ADDRESS);

export const LAMPORTS_PER_SOL = 1_000_000_000n;
export const MAX_TIP_LAMPORTS = 10n * LAMPORTS_PER_SOL;
export const TIP_PRESETS = ["0.01", "0.05", "0.1"] as const;
export const FALLBACK_TIP_FEE_LAMPORTS = 5_000n;

export type ParseSolFailReason =
  | "empty"
  | "invalid"
  | "not-positive"
  | "too-large"
  | "too-many-decimals";

export type ParseSolResult =
  | { ok: true; lamports: bigint }
  | { ok: false; reason: ParseSolFailReason };

export function parseSolToLamports(input: string): ParseSolResult {
  const t = input.trim();
  if (t.length === 0) return { ok: false, reason: "empty" };
  if (!/^\d+(\.\d+)?$/.test(t)) return { ok: false, reason: "invalid" };
  const [wholeRaw, fracRaw = ""] = t.split(".");
  if (fracRaw.length > 9) return { ok: false, reason: "too-many-decimals" };
  const whole = BigInt(wholeRaw);
  const frac = BigInt(fracRaw.padEnd(9, "0"));
  const lamports = whole * LAMPORTS_PER_SOL + frac;
  if (lamports <= 0n) return { ok: false, reason: "not-positive" };
  if (lamports > MAX_TIP_LAMPORTS) return { ok: false, reason: "too-large" };
  return { ok: true, lamports };
}

export function canCoverAmountAndFee(balanceLamports: bigint, amountLamports: bigint, feeLamports: bigint): boolean {
  if (amountLamports <= 0n || feeLamports < 0n || balanceLamports < 0n) return false;
  return balanceLamports >= amountLamports + feeLamports;
}

export function buildTipTransferTx(from: PublicKey, lamports: bigint): Transaction {
  if (lamports <= 0n || lamports > MAX_TIP_LAMPORTS) {
    throw new Error("invalid tip lamports");
  }
  if (lamports > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("tip exceeds safe integer");
  }
  const tx = new Transaction();
  tx.add(
    SystemProgram.transfer({
      fromPubkey: from,
      toPubkey: TIP_RECIPIENT,
      lamports: Number(lamports),
    }),
  );
  tx.feePayer = from;
  return tx;
}

export function isWalletRejection(err: unknown): boolean {
  const name = err instanceof Error ? err.name : "";
  const msg = err instanceof Error ? err.message : String(err);
  const blob = `${name} ${msg}`;
  return /user rejected|rejected the request|denied by user|cancelled|canceled|WalletSignTransactionError/i.test(
    blob,
  );
}

export type TipSendResult =
  | { ok: true; signature: string }
  | { ok: false; kind: "cancelled" | "error"; message: string };

export async function sendTip(opts: {
  connection: Connection;
  from: PublicKey;
  signTransaction: (tx: Transaction) => Promise<Transaction>;
  lamports: bigint;
}): Promise<TipSendResult> {
  const tx = buildTipTransferTx(opts.from, opts.lamports);
  const { blockhash, lastValidBlockHeight } = await opts.connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;

  let fee = FALLBACK_TIP_FEE_LAMPORTS;
  try {
    const feeMsg = await opts.connection.getFeeForMessage(tx.compileMessage(), "confirmed");
    if (typeof feeMsg.value === "number" && Number.isFinite(feeMsg.value) && feeMsg.value >= 0) {
      fee = BigInt(feeMsg.value);
    }
  } catch {
    fee = FALLBACK_TIP_FEE_LAMPORTS;
  }

  const balance = BigInt(await opts.connection.getBalance(opts.from, "confirmed"));
  if (!canCoverAmountAndFee(balance, opts.lamports, fee)) {
    return { ok: false, kind: "error", message: "Balance too low for amount plus network fee" };
  }

  let signed: Transaction;
  try {
    signed = await opts.signTransaction(tx);
  } catch (err) {
    if (isWalletRejection(err)) {
      return { ok: false, kind: "cancelled", message: "Cancelled" };
    }
    return { ok: false, kind: "error", message: err instanceof Error ? err.message : String(err) };
  }

  let signature: string;
  try {
    signature = await opts.connection.sendRawTransaction(signed.serialize(), { skipPreflight: false });
  } catch (err) {
    if (isWalletRejection(err)) {
      return { ok: false, kind: "cancelled", message: "Cancelled" };
    }
    return { ok: false, kind: "error", message: err instanceof Error ? err.message : String(err) };
  }

  const outcome = await confirmClaimSignature(
    opts.connection,
    signature,
    blockhash,
    lastValidBlockHeight,
  );
  if (outcome === "landed") return { ok: true, signature };
  return { ok: false, kind: "error", message: `Tip did not land (${outcome})` };
}

export function tipFailLabel(reason: ParseSolFailReason): string {
  switch (reason) {
    case "empty":
      return "Choose an amount";
    case "invalid":
      return "Enter a valid SOL amount";
    case "not-positive":
      return "Amount must be greater than 0";
    case "too-large":
      return "Max tip is 10 SOL";
    case "too-many-decimals":
      return "At most 9 decimal places";
    default: {
      const _exhaustive: never = reason;
      return String(_exhaustive);
    }
  }
}
