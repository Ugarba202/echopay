import { CheckCircle2, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

type StatusKind = "info" | "success" | "warning" | "error";

type StatusMessageProps = {
  kind?: StatusKind;
  children: ReactNode;
  className?: string;
};

const icons = {
  info: Info,
  success: CheckCircle2,
  warning: TriangleAlert,
  error: TriangleAlert,
};

export function StatusMessage({
  kind = "info",
  children,
  className = "",
}: StatusMessageProps) {
  const Icon = icons[kind];

  return (
    <div
      className={`status-message status-${kind} ${className}`}
      role={kind === "error" ? "alert" : "status"}
      aria-live={kind === "error" ? "assertive" : "polite"}
    >
      <Icon aria-hidden="true" size={18} strokeWidth={2.25} />
      <span>{children}</span>
    </div>
  );
}
