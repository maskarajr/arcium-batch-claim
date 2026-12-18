import { describe, expect, it } from "vitest";
import {
  claimableHeadlineMeta,
  groupReadyTotals,
  isLookupGroupBusy,
  lookupRunSummary,
  walletMayPrefillLookup,
} from "./lookupUi";

describe("walletMayPrefillLookup", () => {
  it("prefills only when input and query are empty", () => {
    expect(walletMayPrefillLookup("", null)).toBe(true);
    expect(walletMayPrefillLookup("   ", null)).toBe(true);
  });

  it("does not overwrite a filled input", () => {
    expect(walletMayPrefillLookup("11111111111111111111111111111111", null)).toBe(false);
    expect(walletMayPrefillLookup("a,b", null)).toBe(false);
  });

  it("does not replace an existing query, including empty or multi", () => {
    expect(walletMayPrefillLookup("", "")).toBe(false);
    expect(walletMayPrefillLookup("", "pk")).toBe(false);
    expect(walletMayPrefillLookup("", "A,B")).toBe(false);
    expect(walletMayPrefillLookup("paste", "A,B")).toBe(false);
  });
});

describe("lookupRunSummary", () => {
  it("counts positions, empty, and errors", () => {
    expect(
      lookupRunSummary([
        { shells: [{ id: 1 }], error: null },
        { shells: [{ id: 2 }], error: null },
        { shells: [], error: null },
      ]),
    ).toBe("3 addresses: 2 with positions, 1 empty, 0 errors");
  });

  it("counts errors and loading", () => {
    expect(
      lookupRunSummary([
        { shells: [{ id: 1 }], error: null },
        { shells: null, error: "RPC 403" },
        { shells: null, error: null },
      ]),
    ).toBe("3 addresses: 1 with positions, 0 empty, 1 error, 1 loading");
  });
});

describe("isLookupGroupBusy", () => {
  it("is busy only until shells or error land", () => {
    expect(isLookupGroupBusy({ shells: null, error: null })).toBe(true);
    expect(isLookupGroupBusy({ shells: [], error: null })).toBe(false);
    expect(isLookupGroupBusy({ shells: null, error: "fail" })).toBe(false);
    expect(isLookupGroupBusy({ shells: [{ id: 1 }], error: null })).toBe(false);
  });
});

describe("claimableHeadlineMeta", () => {
  it("leaves a single address unlabeled", () => {
    expect(claimableHeadlineMeta(1, 4)).toBe("4 epochs");
    expect(claimableHeadlineMeta(0, 0)).toBe("0 epochs");
  });

  it("labels a combined multi-address total", () => {
    expect(claimableHeadlineMeta(2, 5)).toBe("5 epochs across 2 addresses");
  });
});

describe("groupReadyTotals", () => {
  it("sums proof-ready rows only", () => {
    expect(
      groupReadyTotals([
        { status: "proof-ready", amountLamports: 1_000n },
        { status: "error", amountLamports: 9_000n },
        { status: "proof-ready", amountLamports: 2_000n },
      ]),
    ).toEqual({ lamports: 3_000n, epochs: 2 });
  });
});
