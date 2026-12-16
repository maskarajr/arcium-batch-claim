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

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
