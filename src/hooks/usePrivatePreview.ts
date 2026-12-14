import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type PrivateBucket = "receipts" | "item-photos";
export const clearPrivatePreviews = "mg:clear-private-previews";
type Preview = { key: string; url: string; pdf: boolean } | { key: string; error: true };

// The server must authorize each view. Never put a signed URL or file in the query cache.
export function usePrivatePreview(bucket: PrivateBucket, path: string | null) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([bucket, path, attempt]);

  useEffect(() => {
    if (!path) return;
    let active = true;
    let controller: AbortController | undefined;
    let url: string | undefined;
    function dispose() {
      controller?.abort();
      if (url) URL.revokeObjectURL(url);
      url = undefined;
    }
    function clear() {
      active = false;
      dispose();
      setPreview(null);
    }
    async function read() {
      dispose();
      setPreview(null);
      if (!active || document.hidden || !path) return;
      controller = new AbortController();
      const { signal } = controller;
      try {
        const { data, error } = await supabase.storage
          .from(bucket)
          .download(path, {}, { cache: "no-store", signal });
        if (signal.aborted) return;
        if (error || !data || !data.size) throw new Error("preview_unavailable");
        const type = data.type.split(";")[0]?.trim().toLowerCase() ?? "";
        const pdf = bucket === "receipts" && type === "application/pdf";
        if (!pdf && !/^image\/(?:jpeg|jpg|png|gif|webp|heic|heif|avif|bmp|tiff)$/.test(type)) {
          throw new Error("unsupported_preview");
        }
        url = URL.createObjectURL(data);
        setPreview({ key, url, pdf });
      } catch {
        if (!signal.aborted) setPreview({ key, error: true });
      }
    }
    void read();
    document.addEventListener("visibilitychange", read);
    window.addEventListener(clearPrivatePreviews, clear);
    return () => {
      active = false;
      dispose();
      document.removeEventListener("visibilitychange", read);
      window.removeEventListener(clearPrivatePreviews, clear);
    };
  }, [bucket, path, key]);

  const current = path && preview?.key === key ? preview : null;
  return {
    file: current && "url" in current ? current : null,
    error: !!current && "error" in current,
    retry: () => setAttempt((value) => value + 1),
  };
}

// Release off-screen images as the user scrolls through a large inventory.
export function useNearViewport() {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        setVisible(entries.some((entry) => entry.isIntersecting));
      },
      { rootMargin: "150px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, visible };
}
