import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import {
  MAX_INVALID_NOTICES,
  MAX_LOOKUP_ADDRESSES,
  MAX_LOOKUP_TOKENS,
  isValidSolanaAddress,
  lookupParseNotices,
  parseLookupAddresses,
  readAddressParam,
  solanaAddressError,
  withAddressParam,
} from "./addressQuery";

const SYSTEM = "11111111111111111111111111111111";

describe("readAddressParam", () => {
  it("returns null when absent", () => {
    expect(readAddressParam("")).toBeNull();
    expect(readAddressParam("?foo=1")).toBeNull();
  });

  it("returns empty string when present but empty", () => {
    expect(readAddressParam("?address=")).toBe("");
    expect(readAddressParam("?address")).toBe("");
  });

  it("reads address and keeps siblings unused", () => {
    expect(readAddressParam(`?foo=1&address=${SYSTEM}`)).toBe(SYSTEM);
  });

  it("returns comma-separated list as one param", () => {
    const B = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
    expect(readAddressParam(`?address=${SYSTEM},${B}`)).toBe(`${SYSTEM},${B}`);
  });
});

describe("isValidSolanaAddress", () => {
  it("accepts a public key", () => {
    expect(isValidSolanaAddress(SYSTEM)).toBe(true);
    expect(isValidSolanaAddress(`  ${SYSTEM}  `)).toBe(true);
  });

  it("rejects junk", () => {
    expect(isValidSolanaAddress("not-a-key")).toBe(false);
    expect(isValidSolanaAddress("")).toBe(false);
    expect(solanaAddressError("not-a-key")).toBe("Non-base58 character");
  });
});

describe("parseLookupAddresses", () => {
  const A = SYSTEM;
  const B = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
  const C = "So11111111111111111111111111111111111111112";

  it("returns empty for blank input", () => {
    expect(parseLookupAddresses("")).toEqual({
      valid: [],
      invalid: [],
      duplicateCount: 0,
      overflowCount: 0,
      tokenOverflowCount: 0,
    });
    expect(parseLookupAddresses("  \n , \t ")).toMatchObject({ valid: [], invalid: [] });
  });

  it("splits on newlines, commas, and spaces", () => {
    expect(parseLookupAddresses(`${A}\n${B}, ${C}`).valid).toEqual([A, B, C]);
    expect(parseLookupAddresses(`${A}  ${B}\t${C}`).valid).toEqual([A, B, C]);
  });

  it("canonicalizes and keeps first-seen order", () => {
    expect(parseLookupAddresses(`  ${A}  `).valid).toEqual([A]);
  });

  it("reports invalid tokens without dropping valids", () => {
    const parsed = parseLookupAddresses(`${A}, not-a-key, ${B}, 0xdead`);
    expect(parsed.valid).toEqual([A, B]);
    expect(parsed.invalid).toHaveLength(2);
    expect(parsed.invalid[0]).toEqual({ token: "not-a-key", error: "Non-base58 character" });
    expect(parsed.invalid[1]?.token).toBe("0xdead");
  });

  it("dedupes by canonical pubkey", () => {
    const parsed = parseLookupAddresses(`${A} ${A} ${B} ${A}`);
    expect(parsed.valid).toEqual([A, B]);
    expect(parsed.duplicateCount).toBe(2);
  });

  it("caps unique valids and counts overflow, not duplicates", () => {
    const keys = Array.from({ length: MAX_LOOKUP_ADDRESSES + 3 }, (_, i) => {
      const bytes = new Uint8Array(32);
      bytes[31] = i + 1;
      return new PublicKey(bytes).toBase58();
    });
    const parsed = parseLookupAddresses(`${keys.join(" ")}\n${keys[0]}`);
    expect(parsed.valid).toEqual(keys.slice(0, MAX_LOOKUP_ADDRESSES));
    expect(parsed.overflowCount).toBe(3);
    expect(parsed.duplicateCount).toBe(1);
    expect(parsed.invalid).toEqual([]);
  });

  it("honors a smaller cap", () => {
    const parsed = parseLookupAddresses(`${A} ${B} ${C}`, 2);
    expect(parsed.valid).toEqual([A, B]);
    expect(parsed.overflowCount).toBe(1);
  });

  it("caps total tokens before classifying", () => {
    const junk = Array.from({ length: MAX_LOOKUP_TOKENS + 7 }, (_, i) => `nope${i}`);
    const parsed = parseLookupAddresses(junk.join(" "));
    expect(parsed.valid).toEqual([]);
    expect(parsed.invalid).toHaveLength(MAX_LOOKUP_TOKENS);
    expect(parsed.tokenOverflowCount).toBe(7);
  });
});

describe("lookupParseNotices", () => {
  it("is empty when input is clean", () => {
    expect(lookupParseNotices(parseLookupAddresses(SYSTEM))).toEqual([]);
  });

  it("lists invalid, duplicates, and cap", () => {
    const parsed = parseLookupAddresses(`${SYSTEM}, no, ${SYSTEM}`);
    const lines = lookupParseNotices({ ...parsed, overflowCount: 2 }, 10);
    expect(lines.some((l) => l.startsWith("no:"))).toBe(true);
    expect(lines).toContain("1 duplicate address skipped.");
    expect(lines.some((l) => l.includes("first 10"))).toBe(true);
  });

  it("shows at most 5 invalid notices plus N more skipped", () => {
    const junk = Array.from({ length: MAX_INVALID_NOTICES + 4 }, (_, i) => `bad${i}`);
    const parsed = parseLookupAddresses(junk.join(","));
    const lines = lookupParseNotices(parsed);
    const invalidLines = lines.filter((l) => l.includes(":"));
    expect(invalidLines).toHaveLength(MAX_INVALID_NOTICES);
    expect(lines).toContain("4 more skipped");
  });
});

describe("withAddressParam", () => {
  it("sets address and preserves other params and hash", () => {
    expect(withAddressParam("/", "?foo=1", "#x", SYSTEM)).toBe(`/?foo=1&address=${SYSTEM}#x`);
  });

  it("replaces existing address", () => {
    expect(withAddressParam("/", "?address=old&foo=1", "", SYSTEM)).toBe(
      `/?address=${SYSTEM}&foo=1`,
    );
  });

  it("removes address when cleared", () => {
    expect(withAddressParam("/", `?address=${SYSTEM}&foo=1`, "#h", "")).toBe("/?foo=1#h");
    expect(withAddressParam("/", `?address=${SYSTEM}`, "", "  ")).toBe("/");
  });
});
