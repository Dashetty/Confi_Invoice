"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Pencil, ReceiptText, Search } from "lucide-react";
import { ConfidenceMeter } from "@/components/ConfidenceMeter";
import { ReceiptThumb } from "@/components/ReceiptThumb";
import { StatusBadge } from "@/components/StatusBadge";
import { api, type InvoiceResponse, type InvoiceStatus } from "@/lib/api";
import {
  formatDate,
  formatMoney,
} from "@/lib/format";

const LEDGER_STATUSES = new Set<InvoiceStatus>(["AUTO_APPROVED", "APPROVED"]);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

function isInvoiceStatus(value: string | null): value is InvoiceStatus {
  return value === "AUTO_APPROVED" || value === "APPROVED";
}

export default function LedgerPage() {
  const [invoices, setInvoices] = useState<InvoiceResponse[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | "ALL">("ALL");
  const [filtersReady, setFiltersReady] = useState(false);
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

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const query = params.get("q");
    const status = params.get("status");
    if (query) setSearch(query);
    if (isInvoiceStatus(status)) setStatusFilter(status);
    setFiltersReady(true);
  }, []);

  useEffect(() => {
    if (!filtersReady) return;
    const params = new URLSearchParams(window.location.search);
    if (search.trim()) params.set("q", search.trim());
    else params.delete("q");
    if (statusFilter === "ALL") params.delete("status");
    else params.set("status", statusFilter);
    const query = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}`,
    );
  }, [search, statusFilter, filtersReady]);

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return invoices
      .filter((invoice) => LEDGER_STATUSES.has(invoice.status))
      .filter(
        (invoice) => statusFilter === "ALL" || invoice.status === statusFilter,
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
      <section className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="eyebrow mb-2">Records</p>
          <h1 className="page-title">Finalized ledger</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status="AUTO_APPROVED" />
            <StatusBadge status="APPROVED" />
            <span className="sr-only">
              Only auto-approved and human-approved invoices are listed.
            </span>
          </div>
        </div>
        <div className="summary-strip min-w-56">
          <p className="kpi-label">Total spend (filtered)</p>
          <p className="kpi-value">{formatMoney(filteredSpend)}</p>
        </div>
      </section>

      {error && (
        <div className="alert alert--danger" role="alert">
          <ReceiptText size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
          <span>Cannot load the ledger: {error}</span>
        </div>
      )}

      <section className="app-panel overflow-hidden" aria-labelledby="ledger-heading">
        <div className="app-panel-header flex-wrap">
          <h2 id="ledger-heading" className="section-title">
            Finalized invoices
          </h2>
          <span className="text-xs text-muted" role="status" aria-live="polite">
            {rows.length} {rows.length === 1 ? "record" : "records"}
          </span>
        </div>

        <div className="flex flex-wrap gap-3 border-b border-hairline px-4 py-4">
          <div className="min-w-56 flex-1">
            <label htmlFor="ledger-search" className="sr-only">
              Search vendor or status
            </label>
            <div className="relative">
              <Search
                size={16}
                strokeWidth={1.75}
                absoluteStrokeWidth
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                id="ledger-search"
                name="q"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search vendor or status…"
                autoComplete="off"
                spellCheck={false}
                className="field-input pl-9"
              />
            </div>
          </div>
          <div className="w-full sm:w-56">
            <label htmlFor="ledger-status" className="sr-only">
              Filter by status
            </label>
            <select
              id="ledger-status"
              name="status"
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as InvoiceStatus | "ALL")
              }
              className="field-select"
            >
              <option value="ALL">All finalized</option>
              <option value="AUTO_APPROVED">Auto-approved</option>
              <option value="APPROVED">Approved</option>
            </select>
          </div>
        </div>

        {loading && (
          <span className="sr-only" role="status" aria-live="polite">
            Loading ledger
          </span>
        )}

        <div className="data-shell">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Vendor</th>
                <th scope="col" className="num col-optional">Date</th>
                <th scope="col" className="num">Total</th>
                <th scope="col" className="num col-optional">Min confidence</th>
                <th scope="col">Status</th>
                <th scope="col" className="col-optional">Edited</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 5 }, (_, row) => (
                  <tr key={`skeleton-${row}`}>
                    <td>
                      <span className="skeleton h-3 w-32" />
                    </td>
                    <td className="col-optional">
                      <span className="skeleton h-3 w-16" />
                    </td>
                    <td>
                      <span className="skeleton ml-auto h-3 w-14" />
                    </td>
                    <td className="col-optional">
                      <span className="skeleton ml-auto h-3 w-12" />
                    </td>
                    <td>
                      <span className="skeleton h-3 w-20" />
                    </td>
                    <td className="col-optional">
                      <span className="skeleton h-3 w-8" />
                    </td>
                    <td>
                      <span className="skeleton h-3 w-12" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center">
                    <div className="flex flex-col items-center gap-2">
                      <ReceiptText size={22} strokeWidth={1.75} absoluteStrokeWidth className="text-muted" aria-hidden="true" />
                      <span className="text-sm text-ink">No finalized invoices match these filters.</span>
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((invoice) => (
                  <tr key={invoice.id}>
                    <td className="cell-strong">
                      <span className="flex min-w-0 items-center gap-2">
                        <ReceiptThumb invoice={invoice} />
                        <span className="truncate">
                          {invoice.final_data?.vendor ??
                            invoice.raw_extraction?.vendor.value ??
                            "Unnamed vendor"}
                        </span>
                      </span>
                    </td>
                    <td className="cell-number col-optional">{formatDate(invoice.final_data?.date)}</td>
                    <td className="cell-number cell-strong">{formatMoney(invoice.final_data?.total)}</td>
                    <td className="cell-number col-optional">
                      <ConfidenceMeter
                        confidence={invoice.min_confidence}
                        label="Minimum confidence"
                      />
                    </td>
                    <td>
                      <StatusBadge status={invoice.status} />
                    </td>
                    <td className="col-optional">
                      {invoice.was_edited ? (
                        <span className="inline-flex items-center text-ink">
                          <Pencil
                            size={13}
                            strokeWidth={2}
                            absoluteStrokeWidth
                            aria-hidden="true"
                          />
                          <span className="sr-only">Edited</span>
                        </span>
                      ) : (
                        <span className="text-muted">
                          <span aria-hidden="true">—</span>
                          <span className="sr-only">Not edited</span>
                        </span>
                      )}
                    </td>
                    <td>
                      <Link
                        href={`/review/${invoice.id}`}
                        className="btn-quiet -ml-2 hover:text-oxblood"
                      >
                        View
                        <ArrowUpRight size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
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
