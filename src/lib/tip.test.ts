import { PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import {
  MAX_TIP_LAMPORTS,
  TIP_RECIPIENT,
  TIP_RECIPIENT_ADDRESS,
  buildTipTransferTx,
  canCoverAmountAndFee,
  isWalletRejection,
  parseSolToLamports,
} from "./tip";

describe("parseSolToLamports", () => {
  it("converts presets with exact integer math", () => {
    expect(parseSolToLamports("0.01")).toEqual({ ok: true, lamports: 10_000_000n });
    expect(parseSolToLamports("0.05")).toEqual({ ok: true, lamports: 50_000_000n });
    expect(parseSolToLamports("0.1")).toEqual({ ok: true, lamports: 100_000_000n });
  });

  it("pads short fractions and accepts 9 decimals", () => {
    expect(parseSolToLamports("1")).toEqual({ ok: true, lamports: 1_000_000_000n });
    expect(parseSolToLamports("1.000000001")).toEqual({ ok: true, lamports: 1_000_000_001n });
  });

  it("rejects empty, non-finite, scientific, negative, and junk", () => {
    expect(parseSolToLamports("")).toEqual({ ok: false, reason: "empty" });
    expect(parseSolToLamports("   ")).toEqual({ ok: false, reason: "empty" });
    expect(parseSolToLamports("NaN")).toEqual({ ok: false, reason: "invalid" });
    expect(parseSolToLamports("Infinity")).toEqual({ ok: false, reason: "invalid" });
    expect(parseSolToLamports("1e-2")).toEqual({ ok: false, reason: "invalid" });
    expect(parseSolToLamports("-0.01")).toEqual({ ok: false, reason: "invalid" });
    expect(parseSolToLamports("0.01.0")).toEqual({ ok: false, reason: "invalid" });
    expect(parseSolToLamports("abc")).toEqual({ ok: false, reason: "invalid" });
  });

  it("rejects zero, extra decimals, and over max", () => {
    expect(parseSolToLamports("0")).toEqual({ ok: false, reason: "not-positive" });
    expect(parseSolToLamports("0.0")).toEqual({ ok: false, reason: "not-positive" });
    expect(parseSolToLamports("0.0000000001")).toEqual({ ok: false, reason: "too-many-decimals" });
    expect(parseSolToLamports("10.000000001")).toEqual({ ok: false, reason: "too-large" });
    expect(parseSolToLamports("11")).toEqual({ ok: false, reason: "too-large" });
  });
});

describe("canCoverAmountAndFee", () => {
  it("requires balance >= amount + fee", () => {
    expect(canCoverAmountAndFee(15_000n, 10_000n, 5_000n)).toBe(true);
    expect(canCoverAmountAndFee(14_999n, 10_000n, 5_000n)).toBe(false);
    expect(canCoverAmountAndFee(10_000n, 10_000n, 0n)).toBe(true);
    expect(canCoverAmountAndFee(10_000n, 0n, 5_000n)).toBe(false);
  });
});

describe("buildTipTransferTx", () => {
  it("builds exactly one SystemProgram transfer to the constant recipient", () => {
    expect(TIP_RECIPIENT.toBase58()).toBe(TIP_RECIPIENT_ADDRESS);
    const from = new PublicKey("11111111111111111111111111111112");
    const lamports = 10_000_000n;
    const tx = buildTipTransferTx(from, lamports);
    expect(tx).toBeInstanceOf(Transaction);
    expect(tx.instructions).toHaveLength(1);
    expect(tx.feePayer?.equals(from)).toBe(true);
    const ix = tx.instructions[0];
    expect(ix.programId.equals(SystemProgram.programId)).toBe(true);
    expect(ix.keys).toHaveLength(2);
    expect(ix.keys[0]?.pubkey.equals(from)).toBe(true);
    expect(ix.keys[0]?.isSigner).toBe(true);
    expect(ix.keys[1]?.pubkey.equals(TIP_RECIPIENT)).toBe(true);
    expect(ix.keys[1]?.pubkey.toBase58()).toBe(TIP_RECIPIENT_ADDRESS);
    expect(ix.keys[1]?.isSigner).toBe(false);
    const data = Buffer.from(ix.data);
    expect(data.readUInt32LE(0)).toBe(2);
    expect(data.readBigUInt64LE(4)).toBe(lamports);
  });

  it("does not include compute-budget or extra programs", () => {
    const from = new PublicKey("11111111111111111111111111111112");
    const tx = buildTipTransferTx(from, MAX_TIP_LAMPORTS);
    const programs = tx.instructions.map((i) => i.programId.toBase58());
    expect(programs).toEqual([SystemProgram.programId.toBase58()]);
  });
});

describe("isWalletRejection", () => {
  it("treats wallet reject as cancel, not a generic error", () => {
    expect(isWalletRejection(new Error("User rejected the request."))).toBe(true);
    const named = new Error("failed");
    named.name = "WalletSignTransactionError";
    expect(isWalletRejection(named)).toBe(true);
    expect(isWalletRejection(new Error("block height exceeded"))).toBe(false);
  });
});
