import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { MaintainerLinks } from "./MaintainerLinks";
import { MAINTAINER, maintainerSocialA11y } from "./lib/maintainer";

describe("MaintainerLinks markup", () => {
  const html = renderToStaticMarkup(createElement(MaintainerLinks));
  const a11y = maintainerSocialA11y();

  it("uses official-mark links with noopener and a11y names, Discord as copy button", () => {
    expect(html).toContain(`href="${MAINTAINER.github.href}"`);
    expect(html).toContain(`href="${MAINTAINER.x.href}"`);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain(`aria-label="${a11y.github}"`);
    expect(html).toContain(`title="${a11y.github}"`);
    expect(html).toContain(`aria-label="${a11y.x}"`);
    expect(html).toContain(`title="${a11y.x}"`);
    expect(html).toContain(`aria-label="${a11y.discordCopy}"`);
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain("<button");
    expect(html).not.toContain(`href="https://discord`);
  });

  it("does not show Discord username text or a separate Copy button", () => {
    expect(html).not.toContain("Discord maskarachico");
    expect(html).not.toContain(">Copy<");
    expect(html).not.toContain(MAINTAINER.discord + "<");
  });
});
