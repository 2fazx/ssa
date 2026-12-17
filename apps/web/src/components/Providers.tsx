"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "@ssa/ui";
import { useState, type ReactNode } from "react";
import { SessionProvider } from "@/lib/session";
import { ProfileGate } from "./ProfileGate";
import { ServiceWorkerRegistrar } from "./ServiceWorker";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
            refetchOnWindowFocus: false
          }
        }
      })
  );
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <ToastProvider>
          {children}
          <ProfileGate />
          <ServiceWorkerRegistrar />
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>
  );
}
