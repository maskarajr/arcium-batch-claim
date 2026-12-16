import { PublicKey } from "@solana/web3.js";

/** Same check lookup uses: `new PublicKey(trimmed)`. */
export function solanaAddressError(value: string): string | null {
  try {
    new PublicKey(value.trim());
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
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
