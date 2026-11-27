"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";
import {
  api,
  type DashboardStatsResponse,
  type InvoiceResponse,
} from "@/lib/api";
import {
  formatConfidence,
  formatDate,
  formatDuration,
  formatMoney,
  formatPercent,
} from "@/lib/format";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png"]);
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png"]);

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
      setFeedback("Only .jpg, .jpeg, and .png images are accepted.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setFeedback("File is too large. Maximum size is 10 MB.");
      return;
    }

    setUploading(true);
    setFeedback("Uploading receipt…");
    try {
      await api.uploadInvoice(file);
      setFeedback("Receipt uploaded. Processing started.");
      await load();
    } catch (uploadError) {
      setFeedback(errorMessage(uploadError));
    } finally {
      setUploading(false);
    }
  }

  const cards = [
    { label: "Total Processed", value: String(stats?.total_processed ?? 0) },
    {
      label: "Auto-Approved %",
      value: formatPercent(stats?.auto_approval_rate ?? 0),
    },
    { label: "Needs Review", value: String(stats?.needs_review_count ?? 0) },
    {
      label: "Field Accuracy (Unmodified) %",
      value: formatPercent(stats?.field_accuracy_rate ?? 0),
    },
  ];

  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Dashboard
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Upload receipts, watch extraction status, and resolve flagged invoices.
        </p>
      </section>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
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
        className={`rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
          dragActive
            ? "border-slate-900 bg-slate-100"
            : "border-slate-300 bg-white"
        }`}
      >
        <label
          htmlFor="receipt-upload"
          className={`inline-flex cursor-pointer items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white ${
            uploading ? "opacity-60" : "hover:bg-slate-800"
          }`}
        >
          {uploading ? "Uploading…" : "Choose an image"}
        </label>
        <input
          id="receipt-upload"
          type="file"
          accept=".jpg,.jpeg,.png,image/jpeg,image/png"
          className="sr-only"
          disabled={uploading}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void handleFile(file);
          }}
        />
        <p className="mt-3 text-sm text-slate-500">
          Drag and drop, or choose a JPG/PNG up to 10 MB.
        </p>
        {feedback && <p className="mt-2 text-sm text-slate-700">{feedback}</p>}
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              {card.label}
            </p>
            <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-900">
              {card.value}
            </p>
          </div>
        ))}
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Live invoices</h2>
          {hasProcessing && (
            <span className="text-xs text-slate-500">Polling every 2s…</span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Vendor</th>
                <th className="px-5 py-3 font-medium">Date</th>
                <th className="px-5 py-3 font-medium">Total</th>
                <th className="px-5 py-3 font-medium">Min confidence</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Processing</th>
                <th className="px-5 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-slate-500">
                    No invoices yet. Upload a receipt to get started.
                  </td>
                </tr>
              ) : (
                invoices.map((invoice) => (
                  <tr key={invoice.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-medium text-slate-900">
                      {invoiceVendor(invoice)}
                    </td>
                    <td className="px-5 py-3 tabular-nums text-slate-600">
                      {invoiceDate(invoice)}
                    </td>
                    <td className="px-5 py-3 tabular-nums text-slate-900">
                      {formatMoney(invoiceTotal(invoice))}
                    </td>
                    <td className="px-5 py-3 tabular-nums text-slate-600">
                      {formatConfidence(invoice.min_confidence)}
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={invoice.status} />
                    </td>
                    <td className="px-5 py-3 tabular-nums text-slate-500">
                      {formatDuration(invoice.processing_ms)}
                    </td>
                    <td className="px-5 py-3">
                      {invoice.status === "PROCESSING" ? (
                        <span className="text-slate-400">Working…</span>
                      ) : (
                        <Link
                          href={`/review/${invoice.id}`}
                          className="font-medium text-slate-900 underline decoration-slate-300 underline-offset-4 hover:decoration-slate-900"
                        >
                          {invoice.status === "NEEDS_REVIEW" ? "Review" : "View"}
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
