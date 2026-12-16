import { afterEach, describe, expect, it, vi } from "vitest";
import {
  copyToClipboard,
  discordCopyStatusLabel,
  MAINTAINER,
  maintainerSocialA11y,
} from "./maintainer";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("MAINTAINER", () => {
  it("keeps github, x, and discord handles in one place", () => {
    expect(MAINTAINER.github.label).toBe("maskarajr");
    expect(MAINTAINER.github.href).toBe("https://github.com/maskarajr");
    expect(MAINTAINER.x.label).toBe("@maskarachico");
    expect(MAINTAINER.x.href).toBe("https://x.com/maskarachico");
    expect(MAINTAINER.discord).toBe("maskarachico");
  });

  it("builds accessible names from those handles", () => {
    expect(maintainerSocialA11y()).toEqual({
      github: "GitHub (maskarajr)",
      x: "X (@maskarachico)",
      discordCopy: "Copy Discord username maskarachico",
    });
  });
});

describe("discordCopyStatusLabel", () => {
  it("exposes brief Copied / Copy failed text for the live region", () => {
    expect(discordCopyStatusLabel("idle")).toBe("");
    expect(discordCopyStatusLabel("copied")).toBe("Copied");
    expect(discordCopyStatusLabel("failed")).toBe("Copy failed");
  });
});

describe("copyToClipboard", () => {
  it("returns true after writeText succeeds", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    await expect(copyToClipboard("maskarachico")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("maskarachico");
  });

  it("returns false when writeText rejects", async () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    await expect(copyToClipboard("maskarachico")).resolves.toBe(false);
  });

  it("returns false when clipboard is missing", async () => {
    vi.stubGlobal("navigator", {});
    await expect(copyToClipboard("maskarachico")).resolves.toBe(false);
  });
});
