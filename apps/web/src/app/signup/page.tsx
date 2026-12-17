import { Suspense } from "react";
import type { Metadata } from "next";
import { Skeleton } from "@ssa/ui";
import { AuthForm } from "@/components/AuthForm";

export const metadata: Metadata = {
  title: "Create account",
  description: "Create a free SSA account — no ads, no paywall, no trackers."
};

export default function SignupPage() {
  return (
    <Suspense
      fallback={
        <div className="ssa-auth" aria-busy="true">
          <Skeleton style={{ width: "min(440px, 100%)", height: 480 }} />
        </div>
      }
    >
      <AuthForm mode="signup" />
    </Suspense>
  );
}
