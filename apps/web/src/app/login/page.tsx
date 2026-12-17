import { Suspense } from "react";
import type { Metadata } from "next";
import { Skeleton } from "@ssa/ui";
import { AuthForm } from "@/components/AuthForm";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to SSA to pick up where you left off."
};

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="ssa-auth" aria-busy="true">
          <Skeleton style={{ width: "min(440px, 100%)", height: 420 }} />
        </div>
      }
    >
      <AuthForm mode="login" />
    </Suspense>
  );
}
