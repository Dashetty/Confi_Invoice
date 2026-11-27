"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StatusBadge } from "@/components/StatusBadge";
import { api, type InvoiceResponse, type InvoiceStatus } from "@/lib/api";
import {
  formatConfidence,
  formatDate,
  formatMoney,
} from "@/lib/format";

const LEDGER_STATUSES = new Set<InvoiceStatus>(["AUTO_APPROVED", "APPROVED"]);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

export default function LedgerPage() {
  const [invoices, setInvoices] = useState<InvoiceResponse[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | "ALL">("ALL");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setInvoices(await api.listInvoices());
      setError(null);
    } catch (loadError) {
      setError(errorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return invoices
      .filter((invoice) => LEDGER_STATUSES.has(invoice.status))
      .filter(
        (invoice) =>
          statusFilter === "ALL" || invoice.status === statusFilter,
      )
      .filter((invoice) => {
        if (!query) return true;
        const vendor = (
          invoice.final_data?.vendor ??
          invoice.raw_extraction?.vendor.value ??
          ""
        ).toLowerCase();
        return vendor.includes(query) || invoice.status.toLowerCase().includes(query);
      });
  }, [invoices, search, statusFilter]);

  const filteredSpend = useMemo(
    () =>
      rows.reduce(
        (total, invoice) => total + (invoice.final_data?.total ?? 0),
        0,
      ),
    [rows],
  );

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Ledger
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Auto-approved and human-approved invoices only.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-5 py-3 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Total spend (filtered)
          </p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
            {formatMoney(filteredSpend)}
          </p>
        </div>
      </section>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap gap-3 border-b border-slate-200 px-5 py-4">
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search vendor or status"
            className="w-full max-w-sm rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-900 focus:ring-1 focus:ring-slate-900"
          />
          <select
            value={statusFilter}
            onChange={(event) =>
              setStatusFilter(event.target.value as InvoiceStatus | "ALL")
            }
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900 focus:ring-1 focus:ring-slate-900"
          >
            <option value="ALL">All finalized</option>
            <option value="AUTO_APPROVED">Auto-approved</option>
            <option value="APPROVED">Approved</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Vendor</th>
                <th className="px-5 py-3 font-medium">Date</th>
                <th className="px-5 py-3 font-medium">Total</th>
                <th className="px-5 py-3 font-medium">Min confidence</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Edited</th>
                <th className="px-5 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-slate-500">
                    Loading ledger…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-slate-500">
                    No finalized invoices match these filters.
                  </td>
                </tr>
              ) : (
                rows.map((invoice) => (
                  <tr key={invoice.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-medium text-slate-900">
                      {invoice.final_data?.vendor ??
                        invoice.raw_extraction?.vendor.value ??
                        "Unnamed vendor"}
                    </td>
                    <td className="px-5 py-3 tabular-nums text-slate-600">
                      {formatDate(invoice.final_data?.date)}
                    </td>
                    <td className="px-5 py-3 tabular-nums text-slate-900">
                      {formatMoney(invoice.final_data?.total)}
                    </td>
                    <td className="px-5 py-3 tabular-nums text-slate-600">
                      {formatConfidence(invoice.min_confidence)}
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={invoice.status} />
                    </td>
                    <td className="px-5 py-3 text-slate-600">
                      {invoice.was_edited ? "Yes" : "No"}
                    </td>
                    <td className="px-5 py-3">
                      <Link
                        href={`/review/${invoice.id}`}
                        className="font-medium text-slate-900 underline decoration-slate-300 underline-offset-4 hover:decoration-slate-900"
                      >
                        View
                      </Link>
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
