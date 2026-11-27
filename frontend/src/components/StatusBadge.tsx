import type { InvoiceStatus } from "@/lib/api";

const styles: Record<InvoiceStatus, string> = {
  PROCESSING: "bg-sky-50 text-sky-700 ring-sky-200",
  AUTO_APPROVED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  NEEDS_REVIEW: "bg-amber-50 text-amber-700 ring-amber-200",
  APPROVED: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  FAILED: "bg-rose-50 text-rose-700 ring-rose-200",
};

export function StatusBadge({ status }: { status: InvoiceStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${styles[status]}`}
    >
      {status.replaceAll("_", " ")}
    </span>
  );
}
