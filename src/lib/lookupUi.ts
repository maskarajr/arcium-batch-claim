/** Wallet connect fills lookup only when the field and `?address=` are empty. */
export function walletMayPrefillLookup(input: string, queryAddress: string | null): boolean {
  if (input.trim().length > 0) return false;
  if (queryAddress !== null) return false;
  return true;
}

export type LookupGroupSnapshot = {
  shells: readonly unknown[] | null;
  error: string | null;
};

export function isLookupGroupBusy(group: LookupGroupSnapshot): boolean {
  return group.shells === null && group.error === null;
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
    else if (g.shells === null) loading += 1;
    else if (g.shells.length > 0) withPositions += 1;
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
