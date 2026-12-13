import { describe, expect, it } from "vitest";
import {
  isValidSolanaAddress,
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
