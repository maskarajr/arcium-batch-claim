import { PublicKey } from "@solana/web3.js";

/** Sequential lookups stay RPC-proxy friendly. */
export const MAX_LOOKUP_ADDRESSES = 10;
/** Hard cap on split tokens so a huge paste cannot enumerate forever. */
export const MAX_LOOKUP_TOKENS = 50;
/** Invalid lines shown in the sheet; extras collapse to "N more skipped". */
export const MAX_INVALID_NOTICES = 5;

export type InvalidLookupToken = {
  token: string;
  error: string;
};

export type ParsedLookupInput = {
  /** Canonical `PublicKey.toBase58()`, first-seen order. */
  valid: string[];
  invalid: InvalidLookupToken[];
  duplicateCount: number;
  /** Unique valid keys past the cap. */
  overflowCount: number;
  /** Tokens past `MAX_LOOKUP_TOKENS` that were not classified. */
  tokenOverflowCount: number;
};

/** Same check lookup uses: `new PublicKey(trimmed)`. */
export function solanaAddressError(value: string): string | null {
  try {
    new PublicKey(value.trim());
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/**
 * Split on newlines, commas, or whitespace. Skip blanks. Validate each token.
 * Invalid tokens do not drop valid ones. Dedupe by canonical pubkey. Cap unique valids.
 */
export function parseLookupAddresses(
  raw: string,
  max = MAX_LOOKUP_ADDRESSES,
): ParsedLookupInput {
  const allTokens = raw.split(/[\s,]+/).map((t) => t.trim()).filter((t) => t.length > 0);
  const tokenOverflowCount = Math.max(0, allTokens.length - MAX_LOOKUP_TOKENS);
  const tokens = allTokens.slice(0, MAX_LOOKUP_TOKENS);
  const seen = new Set<string>();
  const valid: string[] = [];
  const invalid: InvalidLookupToken[] = [];
  let duplicateCount = 0;
  let overflowCount = 0;

  for (const token of tokens) {
    const error = solanaAddressError(token);
    if (error) {
      invalid.push({ token, error });
      continue;
    }
    const canonical = new PublicKey(token.trim()).toBase58();
    if (seen.has(canonical)) {
      duplicateCount += 1;
      continue;
    }
    seen.add(canonical);
    if (valid.length >= max) {
      overflowCount += 1;
      continue;
    }
    valid.push(canonical);
  }

  return { valid, invalid, duplicateCount, overflowCount, tokenOverflowCount };
}

function clipToken(token: string): string {
  return token.length > 48 ? `${token.slice(0, 24)}…${token.slice(-8)}` : token;
}

/** Human lines for invalid / duplicate / cap. Empty if none. */
export function lookupParseNotices(parsed: ParsedLookupInput, max = MAX_LOOKUP_ADDRESSES): string[] {
  const lines: string[] = [];
  const shownInvalid = parsed.invalid.slice(0, MAX_INVALID_NOTICES);
  for (const item of shownInvalid) {
    lines.push(`${clipToken(item.token)}: ${item.error}`);
  }
  const extraInvalid = parsed.invalid.length - shownInvalid.length;
  if (extraInvalid > 0) {
    lines.push(`${extraInvalid} more skipped`);
  }
  if (parsed.tokenOverflowCount > 0) {
    lines.push(
      `Only the first ${MAX_LOOKUP_TOKENS} tokens were parsed (${parsed.tokenOverflowCount} extra skipped).`,
    );
  }
  if (parsed.duplicateCount > 0) {
    lines.push(
      parsed.duplicateCount === 1
        ? "1 duplicate address skipped."
        : `${parsed.duplicateCount} duplicate addresses skipped.`,
    );
  }
  if (parsed.overflowCount > 0) {
    lines.push(
      `Only the first ${max} unique addresses are looked up (${parsed.overflowCount} extra skipped).`,
    );
  }
  return lines;
}

export function isValidSolanaAddress(value: string): boolean {
  return solanaAddressError(value) === null;
}

/** `null` if `address` is absent. Present but empty is `""`. */
export function readAddressParam(search: string): string | null {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (!params.has("address")) return null;
  return params.get("address") ?? "";
}

export function withAddressParam(
  pathname: string,
  search: string,
  hash: string,
  address: string | null,
): string {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const trimmed = address?.trim() ?? "";
  if (trimmed) params.set("address", trimmed);
  else params.delete("address");
  const q = params.toString();
  return `${pathname}${q ? `?${q}` : ""}${hash}`;
}

export function replaceAddressSearchParam(address: string | null): void {
  if (typeof window === "undefined") return;
  const next = withAddressParam(
    window.location.pathname,
    window.location.search,
    window.location.hash,
    address,
  );
  const cur = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next === cur) return;
  window.history.replaceState(window.history.state, "", next);
}
