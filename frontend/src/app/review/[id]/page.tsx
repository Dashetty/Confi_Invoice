"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  FileImage,
  Info,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import { ConfidenceBadge } from "@/components/ConfidenceBadge";
import { CONFIDENCE_THRESHOLD, ConfidenceMeter } from "@/components/ConfidenceMeter";
import { StatusBadge } from "@/components/StatusBadge";
import {
  api,
  receiptImageUrl,
  type CleanInvoiceData,
  type CleanLineItem,
  type ExtractedField,
  type ExtractedLineItem,
  type InvoiceResponse,
} from "@/lib/api";
import { formatConfidence, formatMoney } from "@/lib/format";

const emptyData: CleanInvoiceData = {
  vendor: null,
  date: null,
  subtotal: null,
  tax: null,
  total: null,
  line_items: [],
};

const MATH_TOLERANCE = 0.05;

const flagLabels: Record<string, string> = {
  vendor: "Low vendor confidence",
  date: "Low date confidence",
  total: "Low total confidence",
  math_mismatch: "Math mismatch",
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

function toNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isLow(field?: ExtractedField<unknown> | null): boolean {
  return field != null && field.confidence < CONFIDENCE_THRESHOLD;
}

function lineItemConfidence(item: ExtractedLineItem): number {
  return Math.min(
    item.description.confidence,
    item.quantity.confidence,
    item.unit_price.confidence,
    item.amount.confidence,
  );
}

function lineItemNullProbability(item: ExtractedLineItem): number {
  return Math.max(
    item.description.null_prob,
    item.quantity.null_prob,
    item.unit_price.null_prob,
    item.amount.null_prob,
  );
}

interface FlagChipData {
  label: string;
  value: string;
  href: string;
  danger: boolean;
}

function buildFlagChip(
  flag: string,
  raw: InvoiceResponse["raw_extraction"],
): FlagChipData | null {
  if (flag === "math_mismatch") {
    const subtotal = raw?.subtotal.value ?? 0;
    const tax = raw?.tax.value ?? 0;
    const total = raw?.total.value ?? 0;
    const delta = subtotal + tax - total;
    return {
      label: "Math",
      value: `${delta > 0 ? "+" : ""}${formatMoney(delta)}`,
      href: "#total",
      danger: true,
    };
  }

  if (flag === "vendor" || flag === "date" || flag === "total") {
    const field = raw?.[flag];
    const label = flag === "vendor" ? "Vendor" : flag === "date" ? "Date" : "Total";
    const value = field?.value;
    const blank =
      value === null ||
      value === undefined ||
      (typeof value === "string" && value.trim() === "");
    return {
      label,
      value: blank ? `${label} missing` : formatConfidence(field?.confidence),
      href: `#${flag}`,
      danger: blank,
    };
  }

  return {
    label: flagLabels[flag] ?? flag.replaceAll("_", " "),
    value: "",
    href: "#total",
    danger: false,
  };
}

function inputClass(flagged: boolean, tone: "oxblood" | "amber" = "oxblood"): string {
  if (!flagged) return "field-input";
  return tone === "amber" ? "field-input field-input--flagged-amber" : "field-input field-input--flagged";
}

interface FieldLabelProps {
  name: string;
  label: string;
  field?: ExtractedField<unknown> | null;
  flagged?: boolean;
}

function FieldLabel({ name, label, field, flagged = false }: FieldLabelProps) {
  return (
    <div className="mb-1.5 flex items-center justify-between gap-2">
      <span className="field-label mb-0" id={`${name}-label`}>
        {label}
      </span>
      {field && (
        <ConfidenceBadge
          confidence={field.confidence}
          nullProbability={field.null_prob}
          flagged={flagged}
        />
      )}
      {flagged && (
        <span id={`${name}-flag`} className="sr-only">
          Flagged for review
        </span>
      )}
    </div>
  );
}

interface TextFieldProps extends FieldLabelProps {
  value: string | null;
  onChange: (value: string) => void;
  tone?: "oxblood" | "amber";
}

function TextField({ value, onChange, tone = "oxblood", ...labelProps }: TextFieldProps) {
  return (
    <label className="block min-w-0" htmlFor={labelProps.name}>
      <FieldLabel {...labelProps} />
      <input
        id={labelProps.name}
        name={labelProps.name}
        type="text"
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        spellCheck={false}
        aria-labelledby={`${labelProps.name}-label`}
        aria-describedby={labelProps.flagged ? `${labelProps.name}-flag` : undefined}
        className={inputClass(Boolean(labelProps.flagged), tone)}
      />
    </label>
  );
}

interface NumberFieldProps extends FieldLabelProps {
  value: number | null;
  onChange: (value: number | null) => void;
  tone?: "oxblood" | "amber";
}

function NumberField({ value, onChange, tone = "oxblood", ...labelProps }: NumberFieldProps) {
  return (
    <label className="block min-w-0" htmlFor={labelProps.name}>
      <FieldLabel {...labelProps} />
      <input
        id={labelProps.name}
        name={labelProps.name}
        type="number"
        step="0.01"
        inputMode="decimal"
        value={value ?? ""}
        onChange={(event) => onChange(toNumber(event.target.value))}
        autoComplete="off"
        aria-labelledby={`${labelProps.name}-label`}
        aria-describedby={labelProps.flagged ? `${labelProps.name}-flag` : undefined}
        className={`${inputClass(Boolean(labelProps.flagged), tone)} cell-mono`}
      />
    </label>
  );
}

export default function ReviewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;

  const [invoice, setInvoice] = useState<InvoiceResponse | null>(null);
  const [form, setForm] = useState<CleanInvoiceData>(emptyData);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [toastVisible, setToastVisible] = useState(false);
  const [rowIds, setRowIds] = useState<string[]>([]);
  const [lineMeta, setLineMeta] = useState<(ExtractedLineItem | null)[]>([]);
  const [removingIndex, setRemovingIndex] = useState<number | null>(null);
  const removeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (removeTimerRef.current !== null) window.clearTimeout(removeTimerRef.current);
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const nextInvoice = await api.getInvoice(id);
      setInvoice(nextInvoice);
      setForm(nextInvoice.final_data ?? emptyData);
      setRowIds((nextInvoice.final_data?.line_items ?? []).map(() => crypto.randomUUID()));
      const cleanItems = nextInvoice.final_data?.line_items ?? [];
      const rawItems = nextInvoice.raw_extraction?.line_items ?? [];
      const aligned =
        nextInvoice.status !== "APPROVED" || !nextInvoice.was_edited;
      setLineMeta(
        cleanItems.map((_, index) => (aligned ? rawItems[index] ?? null : null)),
      );
      setRemovingIndex(null);
      setSaved(false);
      setError(null);
    } catch (loadError) {
      setError(errorMessage(loadError));
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const flagged = useMemo(
    () => new Set(invoice?.flagged_fields ?? []),
    [invoice],
  );
  const mathMismatch = flagged.has("math_mismatch");

  const dirty = useMemo(() => {
    if (!invoice) return false;
    return JSON.stringify(form) !== JSON.stringify(invoice.final_data ?? emptyData);
  }, [form, invoice]);

  useEffect(() => {
    if (!dirty || saved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saved]);

  function setField<K extends keyof CleanInvoiceData>(
    key: K,
    value: CleanInvoiceData[K],
  ) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function setLineItem(
    index: number,
    key: keyof CleanLineItem,
    value: string | number | null,
  ) {
    setLineMeta((current) =>
      current.map((meta, metaIndex) => (metaIndex === index ? null : meta)),
    );
    setForm((current) => ({
      ...current,
      line_items: current.line_items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [key]: value } : item,
      ),
    }));
  }

  function addLineItem() {
    setRowIds((current) => [...current, crypto.randomUUID()]);
    setLineMeta((current) => [...current, null]);
    setForm((current) => ({
      ...current,
      line_items: [
        ...current.line_items,
        { description: null, quantity: null, unit_price: null, amount: null },
      ],
    }));
  }

  function removeLineItem(index: number) {
    if (removingIndex !== null) return;
    setRemovingIndex(index);
    removeTimerRef.current = window.setTimeout(() => {
      setForm((current) => ({
        ...current,
        line_items: current.line_items.filter((_, itemIndex) => itemIndex !== index),
      }));
      setRowIds((current) => current.filter((_, itemIndex) => itemIndex !== index));
      setLineMeta((current) => current.filter((_, itemIndex) => itemIndex !== index));
      setRemovingIndex(null);
      removeTimerRef.current = null;
    }, 140);
  }

  async function approve() {
    setSaving(true);
    setError(null);
    try {
      await api.reviewInvoice(id, form);
      setSaved(true);
      setToastVisible(true);
      window.setTimeout(() => router.push("/"), 240);
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  if (!invoice) {
    return (
      <div className="space-y-5">
        {error && (
          <div className="alert alert--danger" role="alert">
            <AlertTriangle size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {!error && (
          <div role="status" aria-live="polite">
            <span className="sr-only">Loading</span>
            <div className="grid gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
              <section className="app-panel self-start p-3">
                <div className="skeleton skeleton--receipt" />
              </section>
              <section className="app-panel p-5">
                <div className="skeleton h-4 w-40" />
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  {Array.from({ length: 5 }, (_, index) => (
                    <div key={index}>
                      <div className="skeleton h-3 w-24" />
                      <div className="skeleton mt-2 h-10 w-full" />
                    </div>
                  ))}
                </div>
                <div className="mt-7">
                  <div className="skeleton h-4 w-24" />
                  {Array.from({ length: 3 }, (_, index) => (
                    <div key={`line-${index}`} className="skeleton mt-3 h-10 w-full" />
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}
      </div>
    );
  }

  const raw = invoice.raw_extraction;
  const flagChips = Array.from(flagged)
    .map((flag) => buildFlagChip(flag, raw))
    .filter((chip): chip is FlagChipData => chip !== null);

  const subtotal = form.subtotal;
  const tax = form.tax;
  const total = form.total;
  const mathOperandsReady = subtotal !== null && tax !== null && total !== null;
  const mathDelta = mathOperandsReady ? subtotal + tax - total : null;
  const mathPasses = mathDelta !== null && Math.abs(mathDelta) <= MATH_TOLERANCE;

  const vendorFlagged = flagged.has("vendor") || isLow(raw?.vendor);
  const dateFlagged = flagged.has("date") || isLow(raw?.date);
  const subtotalLow = isLow(raw?.subtotal);
  const taxLow = isLow(raw?.tax);
  const subtotalFlagged = mathMismatch || subtotalLow;
  const taxFlagged = mathMismatch || taxLow;
  const totalLow = isLow(raw?.total);
  const totalFlagged = flagged.has("total") || totalLow || mathMismatch;
  const subtotalTone = subtotalLow ? "oxblood" : "amber";
  const taxTone = taxLow ? "oxblood" : "amber";
  const totalTone = flagged.has("total") || totalLow ? "oxblood" : "amber";

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Link href="/" className="btn-quiet -ml-2 mb-2">
            <ArrowLeft size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
            Back to queue
          </Link>
          <h1 className="page-title">Review invoice</h1>
        </div>
        <StatusBadge status={invoice.status} />
      </section>

      {error && (
        <div className="alert alert--danger" role="alert">
          <AlertTriangle size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {flagChips.length > 0 && (
        <div className="flag-chips" role="status" aria-live="polite">
          <span className="sr-only">
            {flagChips.length === 1
              ? "1 field needs attention"
              : `${flagChips.length} fields need attention`}
          </span>
          <span className="flag-count mono" aria-hidden="true">
            <AlertTriangle size={12} strokeWidth={2} absoluteStrokeWidth />
            {flagChips.length}
          </span>
          {flagChips.map((chip) => (
            <a
              key={`${chip.href}-${chip.label}`}
              href={chip.href}
              className={`flag-chip ${chip.danger ? "flag-chip--danger" : ""}`.trim()}
            >
              {chip.label}
              {chip.value && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="flag-chip__value">{chip.value}</span>
                </>
              )}
            </a>
          ))}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <section
          className="app-panel self-start p-3 lg:sticky lg:top-6"
          style={{ backgroundColor: "var(--bg-subtle)" }}
          aria-labelledby="receipt-heading"
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 id="receipt-heading" className="section-title">
              Receipt
            </h2>
            <span className="chip">Original</span>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={receiptImageUrl(invoice)}
            alt="Uploaded receipt"
            width={1200}
            height={1600}
            loading="eager"
            fetchPriority="high"
            className="receipt-image"
          />
        </section>

        <section className="app-panel p-5 review-form" aria-labelledby="fields-heading">
          <h2 id="fields-heading" className="section-title mb-5">
            Extracted fields
          </h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              name="vendor"
              label="Vendor"
              value={form.vendor}
              onChange={(value) => setField("vendor", value)}
              field={raw?.vendor}
              flagged={vendorFlagged}
            />
            <TextField
              name="date"
              label="Date"
              value={form.date}
              onChange={(value) => setField("date", value)}
              field={raw?.date}
              flagged={dateFlagged}
            />
            <NumberField
              name="subtotal"
              label="Subtotal"
              value={form.subtotal}
              onChange={(value) => setField("subtotal", value)}
              field={raw?.subtotal}
              flagged={subtotalFlagged}
              tone={subtotalTone}
            />
            <NumberField
              name="tax"
              label="Tax"
              value={form.tax}
              onChange={(value) => setField("tax", value)}
              field={raw?.tax}
              flagged={taxFlagged}
              tone={taxTone}
            />
            <NumberField
              name="total"
              label="Total"
              value={form.total}
              onChange={(value) => setField("total", value)}
              field={raw?.total}
              flagged={totalFlagged}
              tone={totalTone}
            />
          </div>

          <div className="mt-7">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="section-title inline-flex items-center gap-2">
                  Line items
                  <span
                    className="advisory-badge"
                    role="img"
                    title="Advisory in V1 — they do not trigger review on their own."
                    aria-label="Advisory in V1 — line items do not trigger review on their own."
                  >
                    <Info size={12} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
                    Advisory
                  </span>
                </h3>
              </div>
              <button type="button" onClick={addLineItem} className="btn-secondary">
                <Plus size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
                Add Row
              </button>
            </div>

            {form.line_items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-[2px] border border-dashed border-hairline px-3 py-8 text-center">
                <FileImage size={20} strokeWidth={1.75} absoluteStrokeWidth className="text-muted" aria-hidden="true" />
                <p className="text-xs text-ink">No line items extracted.</p>
              </div>
            ) : (
              <div className="line-items">
                <div className="line-grid line-grid--head" aria-hidden="true">
                  <span>Description</span>
                  <span>Qty</span>
                  <span>Unit</span>
                  <span>Amount</span>
                  <span />
                </div>
                {form.line_items.map((item, index) => (
                  <div
                    className={`line-grid line-row ${removingIndex === index ? "line-grid--exiting" : ""}`}
                    key={rowIds[index] ?? index}
                  >
                    <div className="min-w-0">
                      <label className="sr-only" htmlFor={`line-${index}-description`}>
                        Line item {index + 1} description
                      </label>
                      <input
                        id={`line-${index}-description`}
                        name={`line_items.${index}.description`}
                        type="text"
                        value={item.description ?? ""}
                        onChange={(event) =>
                          setLineItem(index, "description", event.target.value)
                        }
                        autoComplete="off"
                        spellCheck={false}
                        className="field-input"
                      />
                      {lineMeta[index] && (
                        <div className="line-confidence">
                          <ConfidenceMeter
                            confidence={lineItemConfidence(lineMeta[index])}
                            nullProbability={lineItemNullProbability(lineMeta[index])}
                            label={`Line item ${index + 1}`}
                          />
                        </div>
                      )}
                    </div>
                    <label className="sr-only" htmlFor={`line-${index}-quantity`}>
                      Line item {index + 1} quantity
                    </label>
                    <input
                      id={`line-${index}-quantity`}
                      name={`line_items.${index}.quantity`}
                      type="number"
                      step="0.01"
                      inputMode="decimal"
                      value={item.quantity ?? ""}
                      onChange={(event) =>
                        setLineItem(index, "quantity", toNumber(event.target.value))
                      }
                      autoComplete="off"
                      className="field-input cell-mono"
                    />
                    <label className="sr-only" htmlFor={`line-${index}-unit`}>
                      Line item {index + 1} unit price
                    </label>
                    <input
                      id={`line-${index}-unit`}
                      name={`line_items.${index}.unit_price`}
                      type="number"
                      step="0.01"
                      inputMode="decimal"
                      value={item.unit_price ?? ""}
                      onChange={(event) =>
                        setLineItem(index, "unit_price", toNumber(event.target.value))
                      }
                      autoComplete="off"
                      className="field-input cell-mono"
                    />
                    <label className="sr-only" htmlFor={`line-${index}-amount`}>
                      Line item {index + 1} amount
                    </label>
                    <input
                      id={`line-${index}-amount`}
                      name={`line_items.${index}.amount`}
                      type="number"
                      step="0.01"
                      inputMode="decimal"
                      value={item.amount ?? ""}
                      onChange={(event) =>
                        setLineItem(index, "amount", toNumber(event.target.value))
                      }
                      autoComplete="off"
                      className="field-input cell-mono"
                    />
                    <button
                      type="button"
                      onClick={() => removeLineItem(index)}
                      disabled={removingIndex !== null}
                      className="line-remove"
                      aria-label={`Remove line item ${index + 1}`}
                    >
                      <Trash2 size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-7 flex flex-wrap items-center justify-between gap-4 border-t border-hairline pt-5">
            <div className="min-w-0">
              {!mathOperandsReady ? (
                <span className="math-check text-muted">
                  <Info size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
                  <span className="mono">—</span>
                  <span className="sr-only">Math check unavailable</span>
                </span>
              ) : (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span
                    className={`math-check ${mathPasses ? "math-check--pass" : "math-check--fail"}`}
                  >
                    {mathPasses ? (
                      <Check size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
                    ) : (
                      <AlertTriangle size={14} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
                    )}
                    <span className="mono text-sm text-ink">
                      {formatMoney(subtotal)} + {formatMoney(tax)} {mathPasses ? "=" : "≠"}{" "}
                      {formatMoney(total)}
                    </span>
                  </span>
                  {!mathPasses && mathDelta !== null && (
                    <span className="math-check__delta math-check--fail mono">
                      {`${mathDelta > 0 ? "+" : ""}${formatMoney(mathDelta)}`}
                    </span>
                  )}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void approve()}
              disabled={saving}
              className="btn-primary"
            >
              <Check size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
              {saving ? (
                <>
                  <Loader2 size={16} strokeWidth={2} absoluteStrokeWidth className="spinner" aria-hidden="true" />
                  Saving
                </>
              ) : (
                <>
                  <Check size={16} strokeWidth={2} absoluteStrokeWidth aria-hidden="true" />
                  Approve & Save
                </>
              )}
            </button>
          </div>
        </section>
      </div>
      {toastVisible && (
        <div className="approval-toast" role="status" aria-live="polite">
          Invoice approved
        </div>
      )}
    </div>
  );
}
