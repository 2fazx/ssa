import type { ReactNode } from "react";

export function EmptyState({
  title,
  body,
  action,
  icon
}: {
  title: string;
  body: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div
      style={{
        display: "grid",
        placeItems: "center",
        textAlign: "center",
        gap: 12,
        padding: "64px 24px",
        border: "1px dashed var(--ssa-border)",
        borderRadius: 8,
        color: "var(--ssa-text-dim)"
      }}
    >
      {icon ? <div aria-hidden="true" style={{ color: "var(--ssa-orange)" }}>{icon}</div> : null}
      <h2 style={{ color: "var(--ssa-text)", fontSize: 22 }}>{title}</h2>
      <p style={{ maxWidth: 460, fontSize: 14 }}>{body}</p>
      {action ? <div style={{ marginTop: 8 }}>{action}</div> : null}
    </div>
  );
}
