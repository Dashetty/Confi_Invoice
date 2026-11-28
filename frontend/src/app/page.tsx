"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  FileImage,
  GitFork,
  Loader2,
  ScanLine,
  UploadCloud,
} from "lucide-react";
import { ConfidenceMeter } from "@/components/ConfidenceMeter";
import { PipelineBar } from "@/components/PipelineBar";
import { ReceiptThumb } from "@/components/ReceiptThumb";
import { StatusBadge } from "@/components/StatusBadge";
import {
  api,
  type DashboardStatsResponse,
  type InvoiceResponse,
} from "@/lib/api";
import {
  formatDate,
  formatDuration,
  formatMoney,
  formatPercent,
} from "@/lib/format";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png"]);
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png"]);

type UploadStatus = "idle" | "busy" | "ok" | "error";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

function invoiceVendor(invoice: InvoiceResponse): string {
  return (
    invoice.final_data?.vendor ??
    invoice.raw_extraction?.vendor.value ??
    "Unnamed vendor"
  );
}

function invoiceDate(invoice: InvoiceResponse): string {
  return formatDate(invoice.final_data?.date ?? invoice.raw_extraction?.date.value);
}

function invoiceTotal(invoice: InvoiceResponse): number | null {
  return invoice.final_data?.total ?? invoice.raw_extraction?.total.value ?? null;
}

export default function DashboardPage() {
  const [invoices, setInvoices] = useState<InvoiceResponse[]>([]);
  const [stats, setStats] = useState<DashboardStatsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<UploadStatus>("idle");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [nextInvoices, nextStats] = await Promise.all([
        api.listInvoices(),
        api.getStats(),
      ]);
      setInvoices(nextInvoices);
      setStats(nextStats);
      setError(null);
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const hasProcessing = useMemo(
    () => invoices.some((invoice) => invoice.status === "PROCESSING"),
    [invoices],
  );

  useEffect(() => {
    if (!hasProcessing) return;
    const timer = window.setInterval(() => void load(), 2000);
    return () => window.clearInterval(timer);
  }, [hasProcessing, load]);

  async function handleFile(file: File | undefined) {
    if (!file) return;

    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!ALLOWED_EXTENSIONS.has(extension) || !ALLOWED_MIME_TYPES.has(file.type)) {
      setFeedback("Only JPG or PNG images are accepted.");
      setStatusTone("error");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setFeedback("File is too large. The maximum is 10 MB.");
      setStatusTone("error");
      return;
    }

    setUploading(true);
    setStatusTone("busy");
    setFeedback("Uploading");
    try {
      await api.uploadInvoice(file);
      setFeedback("Queued");
      setStatusTone("ok");
      await load();
    } catch (uploadError) {
      setFeedback(errorMessage(uploadError));
      setStatusTone("error");
    } finally {
      setUploading(false);
    }
  }

  const cards = [
    { label: "Total processed", value: String(stats?.total_processed ?? 0) },
    {
      label: "Auto-approved",
      value: formatPercent(stats?.auto_approval_rate ?? 0),
    },
    { label: "Needs review", value: String(stats?.needs_review_count ?? 0) },
    {
      label: "Field accuracy (unmodified)",
      value: formatPercent(stats?.field_accuracy_rate ?? 0),
    },
  ];

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-2">Operations</p>
          <h1 className="page-title">Invoice review queue</h1>
          <ol className="pipeline-strip" aria-label="Pipeline stages">
            {[
              { label: "Upload", Icon: UploadCloud },
              { label: "Extract", Icon: ScanLine },
              { label: "Route", Icon: GitFork },
              { label: "Review", Icon: CheckCircle2 },
            ].map(({ label, Icon }, index, stages) => (
              <li key={label} className="pipeline-strip__step">
                <Icon size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
                {label}
                {index < stages.length - 1 && (
                  <span className="pipeline-strip__sep" aria-hidden="true">
                    →
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
      </section>

      {error && (
        <div className="alert alert--danger" role="alert">
          <AlertTriangle size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
          <span>Cannot load the queue: {error}</span>
        </div>
      )}

      <section
        onDragOver={(event) => {
          event.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragActive(false);
          void handleFile(event.dataTransfer.files[0]);
        }}
        className={`upload-bar ${dragActive ? "upload-bar--active" : ""}`}
        aria-labelledby="upload-heading"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[2px] bg-review-bg text-review-text">
              <UploadCloud size={18} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id="upload-heading" className="section-title">
                Upload a receipt
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="chip">JPG</span>
                <span className="chip">PNG</span>
                <span className="chip">≤ 10 MB</span>
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <input
              ref={fileInputRef}
              id="receipt-upload"
              type="file"
              accept=".jpg,.jpeg,.png,image/jpeg,image/png"
              className="hidden"
              disabled={uploading}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                void handleFile(file);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="btn-primary"
            >
              {uploading ? "Uploading…" : "Upload Receipt"}
            </button>
          </div>
        </div>
        <p
          className="flex items-center gap-2 border-t border-hairline px-4 py-2 text-xs text-muted"
          role="status"
          aria-live="polite"
        >
          {statusTone === "busy" && (
            <Loader2
              size={13}
              strokeWidth={2}
              absoluteStrokeWidth
              className="spinner shrink-0"
              aria-hidden="true"
            />
          )}
          {statusTone === "ok" && (
            <CheckCircle2
              size={13}
              strokeWidth={2}
              absoluteStrokeWidth
              className="shrink-0 text-approved-text"
              aria-hidden="true"
            />
          )}
          {statusTone === "error" && (
            <AlertTriangle
              size={13}
              strokeWidth={2}
              absoluteStrokeWidth
              className="shrink-0 text-failed-text"
              aria-hidden="true"
            />
          )}
          {statusTone === "idle" && (
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-muted"
              aria-hidden="true"
            />
          )}
          <span>
            {statusTone === "busy"
              ? "Uploading"
              : statusTone === "idle"
                ? "Ready"
                : feedback}
          </span>
        </p>
      </section>

      <section aria-labelledby="overview-heading">
        <h2 id="overview-heading" className="sr-only">
          Queue overview
        </h2>
        <div className="kpi-strip">
          {cards.map((card) => (
            <div key={card.label} className="kpi-item">
              <p className="kpi-label">{card.label}</p>
              <p className="kpi-value">{card.value}</p>
            </div>
          ))}
          <div className="kpi-breakdown">
            <PipelineBar
              autoApproved={stats?.auto_approved_count ?? 0}
              needsReview={stats?.needs_review_count ?? 0}
              approved={stats?.approved_count ?? 0}
            />
          </div>
        </div>
      </section>

      <section className="app-panel overflow-hidden" aria-labelledby="live-heading">
        <div className="app-panel-header">
          <h2 id="live-heading" className="section-title">
            Live invoices
          </h2>
          {hasProcessing && (
            <span className="live-pill">
              <span className="live-dot" aria-hidden="true" />
              Live
              <span className="sr-only">Updating every 2 seconds</span>
            </span>
          )}
        </div>
        <div className="data-shell">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Vendor</th>
                <th scope="col" className="num col-optional">Date</th>
                <th scope="col" className="num">Total</th>
                <th scope="col" className="num col-optional">Min confidence</th>
                <th scope="col">Status</th>
                <th scope="col" className="num col-optional">Processing</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {invoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center">
                    <div className="flex flex-col items-center gap-2">
                      <FileImage size={22} strokeWidth={1.75} absoluteStrokeWidth className="text-muted" aria-hidden="true" />
                      <span className="text-sm text-ink">No invoices yet.</span>
                      <span className="text-xs text-muted">Upload a receipt to start the queue.</span>
                    </div>
                  </td>
                </tr>
              ) : (
                invoices.map((invoice) => (
                  <tr key={invoice.id}>
                    <td className="cell-strong">
                      <span className="flex min-w-0 items-center gap-2">
                        <ReceiptThumb invoice={invoice} />
                        <span className="truncate">{invoiceVendor(invoice)}</span>
                      </span>
                    </td>
                    <td className="cell-number col-optional">{invoiceDate(invoice)}</td>
                    <td className="cell-number cell-strong">{formatMoney(invoiceTotal(invoice))}</td>
                    <td className="cell-number col-optional">
                      <ConfidenceMeter
                        confidence={invoice.min_confidence}
                        label="Minimum confidence"
                      />
                    </td>
                    <td>
                      <StatusBadge status={invoice.status} />
                    </td>
                    <td className="cell-number col-optional">{formatDuration(invoice.processing_ms)}</td>
                    <td>
                      {invoice.status === "PROCESSING" ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                          <Loader2
                            size={14}
                            strokeWidth={2}
                            absoluteStrokeWidth
                            className="spinner"
                            aria-hidden="true"
                          />
                          <span className="sr-only">Processing</span>
                        </span>
                      ) : (
                        <Link
                          href={`/review/${invoice.id}`}
                          className="btn-quiet -ml-2 hover:text-oxblood"
                        >
                          {invoice.status === "NEEDS_REVIEW" ? (
                            <AlertTriangle
                              size={14}
                              strokeWidth={2}
                              absoluteStrokeWidth
                              aria-hidden="true"
                            />
                          ) : (
                            <Eye
                              size={14}
                              strokeWidth={2}
                              absoluteStrokeWidth
                              aria-hidden="true"
                            />
                          )}
                          {invoice.status === "NEEDS_REVIEW" ? "Review" : "View"}
                          <ArrowUpRight size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
                        </Link>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
