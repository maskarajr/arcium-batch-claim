import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "index.html"), "utf8");

function metaContent(attr: "name" | "property", key: string): string | undefined {
  const re = new RegExp(
    `<meta\\s+${attr}="${key}"\\s+content="([^"]+)"`,
  );
  return html.match(re)?.[1];
}

describe("share meta tags", () => {
  it("has title, description, Open Graph, and Twitter cards", () => {
    expect(html).toMatch(/<title>Arcium Batch Claim<\/title>/);
    expect(metaContent("name", "description")).toMatch(/Unofficial community helper/);
    expect(metaContent("property", "og:title")).toBe("Arcium Batch Claim");
    expect(metaContent("property", "og:type")).toBe("website");
    expect(metaContent("property", "og:url")).toBe("https://arcium-batch-claim.vercel.app/");
    expect(metaContent("property", "og:image")).toBe("https://arcium-batch-claim.vercel.app/og.png?v=2");
    expect(metaContent("property", "og:image:alt")).toMatch(/unofficial/i);
    expect(metaContent("property", "og:image:alt")).toMatch(/maskarajr/);
    expect(metaContent("property", "og:image:alt")).toMatch(/@maskarachico/);
    expect(metaContent("property", "og:site_name")).toBe("Arcium Batch Claim");
    expect(metaContent("name", "twitter:card")).toBe("summary_large_image");
    expect(metaContent("name", "twitter:title")).toBe("Arcium Batch Claim");
    expect(metaContent("name", "twitter:image")).toBe("https://arcium-batch-claim.vercel.app/og.png?v=2");
    expect(metaContent("name", "twitter:image:alt")).toMatch(/unofficial/i);
    expect(metaContent("name", "twitter:image:alt")).toMatch(/maskarajr/);
    expect(metaContent("name", "twitter:creator")).toBe("@maskarachico");
    expect(metaContent("name", "twitter:site")).toBe("@maskarachico");
  });
});
