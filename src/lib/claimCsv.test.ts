import { describe, expect, it } from "vitest";
import { activityItems } from "./activity";
import type { ClaimProgress } from "./claim";
import {
  CLAIM_CSV_HEADER,
  claimCsvFilename,
  lamportsToSolExact,
  toClaimCsv,
} from "./claimCsv";

const stake = "7Jd9xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxJPG1";
const primary = "EG2KxxxxxxxxxxxxxxxxxxxxxxxxxxxxKENT";

const base = {
  epoch: 368n,
  stakeOffset: 1n,
  amountLamports: 1_000_000_000n,
  signature: "sigA",
  operatorName: "Greenfield",
  delegatedStakeAcc: stake,
};

function claimed(over: Partial<typeof base> = {}): ClaimProgress {
  return { kind: "claimed", ...base, ...over };
}

describe("lamportsToSolExact", () => {
  it("pads 9 decimal places (no float, no trim)", () => {
    expect(lamportsToSolExact(1_000_000_000n)).toBe("1.000000000");
    expect(lamportsToSolExact(29_000n)).toBe("0.000029000");
    expect(lamportsToSolExact(0n)).toBe("0.000000000");
  });
});

describe("toClaimCsv", () => {
  const fixture = activityItems([
    { kind: "sending", total: 2 },
    claimed(),
    claimed({
      epoch: 369n,
      amountLamports: 29_000n,
      signature: "sig,B\"quote",
      operatorName: "unknown",
      delegatedStakeAcc: "otherStakeAcc111111111111111111111111111111",
    }),
    {
      kind: "claim-error",
      ...base,
      epoch: 370n,
      amountLamports: 0n,
      signature: null,
      operatorName: "=HYPERLINK",
      delegatedStakeAcc: stake,
      message: "dropped",
    },
    {
      kind: "exit",
      action: "undelegate" as const,
      operatorName: "Greenfield",
      delegatedStakeAcc: stake,
      signature: "exitSig",
    },
  ]);

  const csv = toClaimCsv(fixture, {
    operatorPrimaryByStakeAcc: new Map([
      [stake, primary],
      ["otherStakeAcc111111111111111111111111111111", "PrimOtherxxxxxxxxxxxxxxxxxxxxxxxxxxXXXX"],
    ]),
  });

  it("emits RFC 4180 CRLF header + claim rows only", () => {
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[0]).toBe(CLAIM_CSV_HEADER);
    expect(lines).toHaveLength(4);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(csv).not.toContain("exitSig");
  });

  it("uses exact SOL, solscan explorer, operator label + primary", () => {
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[3]).toBe(
      `368,1.000000000,sigA,https://solscan.io/tx/sigA,Greenfield,${primary},${stake},claimed`,
    );
    expect(lines[2]).toContain("0.000029000");
    expect(lines[2]).toContain("PrimOtherxxxxxxxxxxxxxxxxxxxxxxxxxxXXXX");
    expect(lines[2]).toContain("Prim...XXXX");
  });

  it("quotes comma/quote fields and guards formula injection", () => {
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[2]).toContain('"sig,B""quote"');
    expect(lines[2]).toContain('"https://solscan.io/tx/sig,B""quote"');
    expect(lines[1]).toMatch(/^370,0\.000000000,,,'=HYPERLINK,/);
    expect(lines[1]).toContain("'=HYPERLINK");
  });

  it("empty input is header only", () => {
    expect(toClaimCsv([])).toBe(`${CLAIM_CSV_HEADER}\r\n`);
  });
});

describe("claimCsvFilename", () => {
  it("uses address short + local YYYY-MM-DD", () => {
    const now = new Date(2026, 11, 13);
    expect(claimCsvFilename(stake, now)).toBe("arcium-claims-7Jd9JPG1-2026-12-13.csv");
    expect(claimCsvFilename("  ", now)).toBe("arcium-claims-unknown-2026-12-13.csv");
  });
});
