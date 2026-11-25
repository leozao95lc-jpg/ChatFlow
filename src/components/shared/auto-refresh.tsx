"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Recarrega os dados do servidor periodicamente, só com a aba visível. */
export function AutoRefresh({ seconds = 10 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
