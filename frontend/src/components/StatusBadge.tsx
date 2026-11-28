import { AlertTriangle, BadgeCheck, CheckCircle2, Clock3, XCircle } from "lucide-react";
import type { InvoiceStatus } from "@/lib/api";

const styles: Record<
  InvoiceStatus,
  { label: string; Icon: typeof Clock3; className: string }
> = {
  PROCESSING: {
    label: "Processing",
    Icon: Clock3,
    className: "border-processing-text/25 bg-processing-bg text-processing-text",
  },
  AUTO_APPROVED: {
    label: "Auto-approved",
    Icon: CheckCircle2,
    className: "border-approved-text/25 bg-approved-bg text-approved-text",
  },
  NEEDS_REVIEW: {
    label: "Needs review",
    Icon: AlertTriangle,
    className: "border-review-text/25 bg-review-bg text-review-text",
  },
  APPROVED: {
    label: "Approved",
    Icon: BadgeCheck,
    className: "border-approved-text/25 bg-approved-bg text-approved-text",
  },
  FAILED: {
    label: "Failed",
    Icon: XCircle,
    className: "border-failed-text/25 bg-failed-bg text-failed-text",
  },
};

export function StatusBadge({ status }: { status: InvoiceStatus }) {
  const { label, Icon, className } = styles[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-[2px] border px-2 py-0.5 text-[11px] font-semibold ${className}`}
    >
      <Icon size={12} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
      {label}
    </span>
  );
}
