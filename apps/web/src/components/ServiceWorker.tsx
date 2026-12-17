"use client";

import { useEffect } from "react";
import { pruneDownloads } from "@/lib/downloads";

export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    void pruneDownloads();
    return () => window.removeEventListener("load", register);
  }, []);
  return null;
}
