import { describe, expect, it } from "vitest";
import {
  claimableHeadlineMeta,
  dropClaimedRows,
  epochRowKey,
  groupReadyTotals,
  isLookupGroupBusy,
  lookupRunSummary,
  walletAddressAfterPkChange,
} from "./lookupUi";

describe("walletAddressAfterPkChange", () => {
  it("fills an empty field when a wallet connects", () => {
    expect(
      walletAddressAfterPkChange({
        prevPk: null,
        nextPk: "AAA",
        field: "",
        queryAddress: null,
        lastAutoFillPk: null,
      }),
    ).toBe("AAA");
  });

  it("does nothing when the public key did not change", () => {
    expect(
      walletAddressAfterPkChange({
        prevPk: "AAA",
        nextPk: "AAA",
        field: "",
        queryAddress: null,
        lastAutoFillPk: "AAA",
      }),
    ).toBeNull();
  });

  it("does not refill after the user clears the field", () => {
    expect(
      walletAddressAfterPkChange({
        prevPk: "AAA",
        nextPk: "AAA",
        field: "",
        queryAddress: null,
        lastAutoFillPk: "AAA",
      }),
    ).toBeNull();
  });

  it("replaces a previous auto-fill when the wallet switches", () => {
    expect(
      walletAddressAfterPkChange({
        prevPk: "AAA",
        nextPk: "BBB",
        field: "AAA",
        queryAddress: "AAA",
        lastAutoFillPk: "AAA",
      }),
    ).toBe("BBB");
  });

  it("does not replace a typed address when the wallet switches", () => {
    expect(
      walletAddressAfterPkChange({
        prevPk: "AAA",
        nextPk: "BBB",
        field: "typed",
        queryAddress: null,
        lastAutoFillPk: "AAA",
      }),
    ).toBeNull();
  });

  it("never replaces an existing ?address= query", () => {
    expect(
      walletAddressAfterPkChange({
        prevPk: null,
        nextPk: "AAA",
        field: "",
        queryAddress: "A,B",
        lastAutoFillPk: null,
      }),
    ).toBeNull();
  });

  it("does not replace a deep-linked address when a wallet connects", () => {
    expect(
      walletAddressAfterPkChange({
        prevPk: null,
        nextPk: "WALLET",
        field: "DEEP",
        queryAddress: "DEEP",
        lastAutoFillPk: null,
      }),
    ).toBeNull();
  });
});

describe("lookupRunSummary", () => {
  it("counts positions, empty, and errors", () => {
    expect(
      lookupRunSummary([
        { shells: [{ id: 1 }], error: null, lookupPending: false },
        { shells: [{ id: 2 }], error: null, lookupPending: false },
        { shells: [], error: null, lookupPending: false },
      ]),
    ).toBe("3 addresses: 2 with positions, 1 empty, 0 errors");
  });

  it("counts pending as loading even after shells arrive", () => {
    expect(
      lookupRunSummary([
        { shells: [{ id: 1 }], error: null, lookupPending: false },
        { shells: [{ id: 2 }], error: null, lookupPending: true },
        { shells: null, error: "RPC 403", lookupPending: false },
      ]),
    ).toBe("3 addresses: 1 with positions, 0 empty, 1 error, 1 loading");
  });
});

describe("isLookupGroupBusy", () => {
  it("stays busy until lookupClaimable settles, even with shells", () => {
    expect(isLookupGroupBusy({ lookupPending: true })).toBe(true);
    expect(isLookupGroupBusy({ lookupPending: false })).toBe(false);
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

describe("dropClaimedRows", () => {
  it("keeps unclaimed epochs and drops session-claimed keys", () => {
    const a = { stakeOffset: 1n, epoch: 10n };
    const b = { stakeOffset: 1n, epoch: 11n };
    expect(dropClaimedRows([a, b], new Set([epochRowKey(a)]))).toEqual([b]);
  });
});
