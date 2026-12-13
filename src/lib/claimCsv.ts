import { operatorCardLabel } from "./operatorLabel";
import type { ActivityItem } from "./activity";

/** Same explorer the activity strip links (`solscan.io/tx/…`). */
export const EXPLORER_TX_URL = "https://solscan.io/tx/";

const LAMPORTS_PER_SOL = 1_000_000_000n;

export type ClaimCsvOptions = {
  /** Operator primary pubkey keyed by delegated stake account. */
  operatorPrimaryByStakeAcc?: ReadonlyMap<string, string>;
};

/** Exact SOL string, always 9 decimal places. No Number/float. */
export function lamportsToSolExact(lamports: bigint): string {
  const neg = lamports < 0n;
  const abs = neg ? -lamports : lamports;
  const whole = abs / LAMPORTS_PER_SOL;
  const frac = (abs % LAMPORTS_PER_SOL).toString().padStart(9, "0");
  return `${neg ? "-" : ""}${whole.toString()}.${frac}`;
}

function csvGuard(value: string): string {
  const c = value.charAt(0);
  if (c === "=" || c === "+" || c === "-" || c === "@") return `'${value}`;
  return value;
}

function csvField(value: string): string {
  const guarded = csvGuard(value);
  if (/[",\r\n]/.test(guarded)) return `"${guarded.replace(/"/g, '""')}"`;
  return guarded;
}

export const CLAIM_CSV_HEADER =
  "epoch,sol,signature,explorer,operator,operator_primary,stake_account,status";

/**
 * Claim rows only. Exits have no epoch/lamports, so they are not tax-receipt
 * data. Status is kept so submitted/error rows are not mixed with landed claims.
 * Timestamp is omitted: activity events do not carry one.
 */
export function toClaimCsv(items: ActivityItem[], opts: ClaimCsvOptions = {}): string {
  const primaryByAcc = opts.operatorPrimaryByStakeAcc;
  const lines = [CLAIM_CSV_HEADER];
  for (const item of items) {
    if (item.kind !== "claim") continue;
    const primary = primaryByAcc?.get(item.delegatedStakeAcc) ?? "";
    const sig = item.signature ?? "";
    const explorer = sig ? `${EXPLORER_TX_URL}${sig}` : "";
    lines.push(
      [
        item.epoch.toString(),
        lamportsToSolExact(item.amountLamports),
        sig,
        explorer,
        operatorCardLabel(item.operatorName, primary),
        primary,
        item.delegatedStakeAcc,
        item.status,
      ]
        .map(csvField)
        .join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}

export function claimCsvFilename(address: string, now = new Date()): string {
  const trimmed = address.trim();
  const raw =
    trimmed.length >= 8 ? `${trimmed.slice(0, 4)}${trimmed.slice(-4)}` : trimmed;
  const short = raw.replace(/[^A-Za-z0-9]/g, "") || "unknown";
  const y = String(now.getFullYear());
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `arcium-claims-${short}-${y}-${m}-${d}.csv`;
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
