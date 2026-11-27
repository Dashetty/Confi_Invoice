"use client";

import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ConfidenceBadge } from "@/components/ConfidenceBadge";
import { StatusBadge } from "@/components/StatusBadge";
import {
  api,
  receiptImageUrl,
  type CleanInvoiceData,
  type CleanLineItem,
  type ExtractedField,
  type InvoiceResponse,
} from "@/lib/api";
import { formatMoney } from "@/lib/format";

const emptyData: CleanInvoiceData = {
  vendor: null,
  date: null,
  subtotal: null,
  tax: null,
  total: null,
  line_items: [],
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

function toNumber(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function inputClass(flagged: boolean): string {
  return `w-full rounded-lg border px-3 py-2 text-sm outline-none transition focus:border-slate-900 focus:ring-1 focus:ring-slate-900 ${
    flagged
      ? "border-rose-300 bg-rose-50/50"
      : "border-slate-200 bg-white focus:bg-white"
  }`;
}

interface FieldLabelProps {
  label: string;
  field?: ExtractedField<unknown> | null;
  flagged?: boolean;
}

function FieldLabel({ label, field, flagged = false }: FieldLabelProps) {
  return (
    <div className="mb-1 flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-slate-600">{label}</span>
      {field && (
        <ConfidenceBadge
          confidence={field.confidence}
          nullProbability={field.null_prob}
          flagged={flagged}
        />
      )}
    </div>
  );
}

interface TextFieldProps extends FieldLabelProps {
  value: string | null;
  onChange: (value: string) => void;
}

function TextField({ value, onChange, ...labelProps }: TextFieldProps) {
  return (
    <label className="block">
      <FieldLabel {...labelProps} />
      <input
        type="text"
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
        className={inputClass(Boolean(labelProps.flagged))}
      />
    </label>
  );
}

interface NumberFieldProps extends FieldLabelProps {
  value: number | null;
  onChange: (value: number | null) => void;
}

function NumberField({ value, onChange, ...labelProps }: NumberFieldProps) {
  return (
    <label className="block">
      <FieldLabel {...labelProps} />
      <input
        type="number"
        step="0.01"
        value={value ?? ""}
        onChange={(event) => onChange(toNumber(event.target.value))}
        className={inputClass(Boolean(labelProps.flagged))}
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

  const load = useCallback(async () => {
    try {
      const nextInvoice = await api.getInvoice(id);
      setInvoice(nextInvoice);
      setForm(nextInvoice.final_data ?? emptyData);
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
    setForm((current) => ({
      ...current,
      line_items: current.line_items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [key]: value } : item,
      ),
    }));
  }

  function addLineItem() {
    setForm((current) => ({
      ...current,
      line_items: [
        ...current.line_items,
        { description: null, quantity: null, unit_price: null, amount: null },
      ],
    }));
  }

  function removeLineItem(index: number) {
    setForm((current) => ({
      ...current,
      line_items: current.line_items.filter((_, itemIndex) => itemIndex !== index),
    }));
  }

  async function approve() {
    setSaving(true);
    setError(null);
    try {
      await api.reviewInvoice(id, form);
      router.push("/");
    } catch (saveError) {
      setError(errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  }

  if (!invoice) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
        {error ?? "Loading invoice…"}
      </div>
    );
  }

  const raw = invoice.raw_extraction;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Review invoice
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Compare the receipt with extracted fields, then approve the corrected data.
          </p>
        </div>
        <StatusBadge status={invoice.status} />
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {mathMismatch && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <strong>Math mismatch:</strong> subtotal + tax does not equal total.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Receipt</h2>
            <span className="text-xs text-slate-500">Original upload</span>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={receiptImageUrl(invoice)}
            alt="Uploaded receipt"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 object-contain"
          />
        </section>

        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Vendor"
              value={form.vendor}
              onChange={(value) => setField("vendor", value)}
              field={raw?.vendor}
              flagged={flagged.has("vendor")}
            />
            <TextField
              label="Date"
              value={form.date}
              onChange={(value) => setField("date", value)}
              field={raw?.date}
              flagged={flagged.has("date")}
            />
            <NumberField
              label="Subtotal"
              value={form.subtotal}
              onChange={(value) => setField("subtotal", value)}
              field={raw?.subtotal}
              flagged={mathMismatch}
            />
            <NumberField
              label="Tax"
              value={form.tax}
              onChange={(value) => setField("tax", value)}
              field={raw?.tax}
              flagged={mathMismatch}
            />
            <NumberField
              label="Total"
              value={form.total}
              onChange={(value) => setField("total", value)}
              field={raw?.total}
              flagged={flagged.has("total") || mathMismatch}
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Line items</h3>
              <button
                type="button"
                onClick={addLineItem}
                className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Add row
              </button>
            </div>

            {form.line_items.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-500">
                No line items extracted.
              </p>
            ) : (
              <div className="space-y-3">
                {form.line_items.map((item, index) => {
                  const rawItem = raw?.line_items[index];
                  return (
                    <div
                      key={index}
                      className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[2fr_repeat(3,1fr)_auto]"
                    >
                      <label className="block">
                        <FieldLabel
                          label="Description"
                          field={rawItem?.description}
                        />
                        <input
                          type="text"
                          value={item.description ?? ""}
                          onChange={(event) =>
                            setLineItem(index, "description", event.target.value)
                          }
                          className={inputClass(false)}
                        />
                      </label>
                      <label className="block">
                        <FieldLabel label="Qty" field={rawItem?.quantity} />
                        <input
                          type="number"
                          step="0.01"
                          value={item.quantity ?? ""}
                          onChange={(event) =>
                            setLineItem(
                              index,
                              "quantity",
                              toNumber(event.target.value),
                            )
                          }
                          className={inputClass(false)}
                        />
                      </label>
                      <label className="block">
                        <FieldLabel label="Unit" field={rawItem?.unit_price} />
                        <input
                          type="number"
                          step="0.01"
                          value={item.unit_price ?? ""}
                          onChange={(event) =>
                            setLineItem(
                              index,
                              "unit_price",
                              toNumber(event.target.value),
                            )
                          }
                          className={inputClass(false)}
                        />
                      </label>
                      <label className="block">
                        <FieldLabel label="Amount" field={rawItem?.amount} />
                        <input
                          type="number"
                          step="0.01"
                          value={item.amount ?? ""}
                          onChange={(event) =>
                            setLineItem(
                              index,
                              "amount",
                              toNumber(event.target.value),
                            )
                          }
                          className={inputClass(false)}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => removeLineItem(index)}
                        className="self-end rounded-md px-2 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
                        aria-label={`Remove line item ${index + 1}`}
                      >
                        Remove
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 pt-4">
            <span className="text-sm text-slate-500">
              Total on form: {formatMoney(form.total)}
            </span>
            <button
              type="button"
              onClick={() => void approve()}
              disabled={saving}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {saving ? "Saving…" : "Approve & Save"}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
