/** Maintainer social handles — change here only. */
export const MAINTAINER = {
  github: {
    label: "maskarajr",
    href: "https://github.com/maskarajr",
  },
  x: {
    label: "@maskarachico",
    href: "https://x.com/maskarachico",
  },
  discord: "maskarachico",
} as const;

export function maintainerSocialA11y() {
  return {
    github: `GitHub (${MAINTAINER.github.label})`,
    x: `X (${MAINTAINER.x.label})`,
    discordCopy: `Copy Discord username ${MAINTAINER.discord}`,
  } as const;
}

export function discordCopyStatusLabel(state: "idle" | "copied" | "failed"): "Copied" | "Copy failed" | "" {
  if (state === "copied") return "Copied";
  if (state === "failed") return "Copy failed";
  return "";
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
