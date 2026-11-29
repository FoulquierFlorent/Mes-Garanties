import { useEffect, useState } from "react";

type Insets = { top: number; right: number; bottom: number; left: number };

/** Radix positions portals against the viewport, not the padded page. */
export function useSafeAreaCollisionPadding(padding: number | Partial<Insets> = 0) {
  const [insets, setInsets] = useState<Insets | null>(null);
  useEffect(() => {
    if (document.documentElement.dataset["nativePlatform"] !== "ios") return;
    const update = () => {
      const style = getComputedStyle(document.documentElement);
      const read = (side: string) => Number.parseFloat(style.getPropertyValue(`--safe-area-${side}`)) || 0;
      setInsets({ top: read("top"), right: read("right"), bottom: read("bottom"), left: read("left") });
    };
    update();
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    return () => {
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
    };
  }, []);
  if (!insets) return padding;
  const base = typeof padding === "number" ? { top: padding, right: padding, bottom: padding, left: padding } : padding;
  return {
    top: insets.top + Math.max(8, base.top ?? 0),
    right: insets.right + Math.max(8, base.right ?? 0),
    bottom: insets.bottom + Math.max(8, base.bottom ?? 0),
    left: insets.left + Math.max(8, base.left ?? 0),
  };
}