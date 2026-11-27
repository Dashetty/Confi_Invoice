export type InvoiceStatus =
  | "PROCESSING"
  | "AUTO_APPROVED"
  | "NEEDS_REVIEW"
  | "APPROVED"
  | "FAILED";

export interface ExtractedField<T> {
  value: T | null;
  confidence: number;
  null_prob: number;
}

export interface ExtractedLineItem {
  description: ExtractedField<string>;
  quantity: ExtractedField<number>;
  unit_price: ExtractedField<number>;
  amount: ExtractedField<number>;
}

export interface RawExtractionPayload {
  vendor: ExtractedField<string>;
  date: ExtractedField<string>;
  subtotal: ExtractedField<number>;
  tax: ExtractedField<number>;
  total: ExtractedField<number>;
  line_items: ExtractedLineItem[];
}

export interface CleanLineItem {
  description: string | null;
  quantity: number | null;
  unit_price: number | null;
  amount: number | null;
}

export interface CleanInvoiceData {
  vendor: string | null;
  date: string | null;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  line_items: CleanLineItem[];
}

export interface InvoiceResponse {
  id: string;
  image_path: string;
  status: InvoiceStatus;
  raw_extraction: RawExtractionPayload | null;
  final_data: CleanInvoiceData | null;
  min_confidence: number | null;
  flagged_fields: string[];
  was_edited: boolean;
  processing_ms: number | null;
  created_at: string;
}

export interface DashboardStatsResponse {
  total_processed: number;
  auto_approved_count: number;
  needs_review_count: number;
  approved_count: number;
  auto_approval_rate: number;
  field_accuracy_rate: number;
}

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      cache: "no-store",
    });
  } catch {
    throw new Error(`Cannot reach the API at ${API_URL}`);
  }

  if (!response.ok) {
    const detail = await response
      .json()
      .then((body: { detail?: unknown }) =>
        typeof body.detail === "string" ? body.detail : response.statusText,
      )
      .catch(() => response.statusText);
    throw new Error(detail || `Request failed with ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export const api = {
  uploadInvoice(file: File): Promise<InvoiceResponse> {
    const body = new FormData();
    body.append("file", file);
    return request<InvoiceResponse>("/api/invoices/upload", {
      method: "POST",
      body,
    });
  },

  listInvoices(status?: InvoiceStatus): Promise<InvoiceResponse[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : "";
    return request<InvoiceResponse[]>(`/api/invoices${query}`);
  },

  getInvoice(id: string): Promise<InvoiceResponse> {
    return request<InvoiceResponse>(`/api/invoices/${encodeURIComponent(id)}`);
  },

  reviewInvoice(
    id: string,
    finalData: CleanInvoiceData,
  ): Promise<InvoiceResponse> {
    return request<InvoiceResponse>(`/api/invoices/${encodeURIComponent(id)}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ final_data: finalData }),
    });
  },

  getStats(): Promise<DashboardStatsResponse> {
    return request<DashboardStatsResponse>("/api/stats");
  },
};

export function receiptImageUrl(invoice: InvoiceResponse): string {
  return `${API_URL}${invoice.image_path}`;
}
