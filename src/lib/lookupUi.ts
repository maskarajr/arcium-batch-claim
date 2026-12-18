/** Apply wallet prefill only when the public key actually changes. */
export type WalletPrefillChange = {
  prevPk: string | null;
  nextPk: string | null;
  field: string;
  queryAddress: string | null;
  lastAutoFillPk: string | null;
};

/**
 * Returns the field value to set, or `null` to leave the field alone.
 * Never called in response to the user editing — only on wallet pk change.
 */
export function walletAddressAfterPkChange(opts: WalletPrefillChange): string | null {
  if (!opts.nextPk || opts.nextPk === opts.prevPk) return null;
  const queryIsAutoFill =
    opts.lastAutoFillPk !== null && opts.queryAddress === opts.lastAutoFillPk;
  if (opts.queryAddress !== null && !queryIsAutoFill) return null;
  if (opts.field.trim() === "") return opts.nextPk;
  if (opts.lastAutoFillPk !== null && opts.field === opts.lastAutoFillPk) return opts.nextPk;
  return null;
}

export type LookupGroupSnapshot = {
  shells: readonly unknown[] | null;
  error: string | null;
  lookupPending: boolean;
};

export function isLookupGroupBusy(group: { lookupPending: boolean }): boolean {
  return group.lookupPending;
}

/** Terminal-style: "3 addresses: 2 with positions, 1 empty, 0 errors". */
export function lookupRunSummary(groups: readonly LookupGroupSnapshot[]): string {
  const n = groups.length;
  let withPositions = 0;
  let empty = 0;
  let errors = 0;
  let loading = 0;
  for (const g of groups) {
    if (g.error) errors += 1;
    else if (g.lookupPending) loading += 1;
    else if ((g.shells?.length ?? 0) > 0) withPositions += 1;
    else empty += 1;
  }
  const noun = n === 1 ? "address" : "addresses";
  const errNoun = errors === 1 ? "error" : "errors";
  let line = `${n} ${noun}: ${withPositions} with positions, ${empty} empty, ${errors} ${errNoun}`;
  if (loading > 0) line += `, ${loading} loading`;
  return line;
}

export function claimableHeadlineMeta(addressCount: number, epochCount: number): string {
  if (addressCount > 1) return `${epochCount} epochs across ${addressCount} addresses`;
  return `${epochCount} epochs`;
}

export function groupReadyTotals(
  rows: readonly { status: string; amountLamports: bigint }[],
): { lamports: bigint; epochs: number } {
  let lamports = 0n;
  let epochs = 0;
  for (const r of rows) {
    if (r.status !== "proof-ready") continue;
    lamports += r.amountLamports;
    epochs += 1;
  }
  return { lamports, epochs };
}

export function epochRowKey(row: { stakeOffset: bigint; epoch: bigint }): string {
  return `${row.stakeOffset}:${row.epoch}`;
}

export function dropClaimedRows<T extends { stakeOffset: bigint; epoch: bigint }>(
  rows: readonly T[],
  claimedKeys: ReadonlySet<string>,
): T[] {
  if (claimedKeys.size === 0) return [...rows];
  return rows.filter((r) => !claimedKeys.has(epochRowKey(r)));
}
