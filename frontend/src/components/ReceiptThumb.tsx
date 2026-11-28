"use client";

import { useState } from "react";
import { FileImage } from "lucide-react";
import { receiptImageUrl, type InvoiceResponse } from "@/lib/api";

/**
 * Decorative 32x40 receipt thumbnail for list rows. Falls back to an icon when
 * the image cannot load, so a broken image never leaves a gap.
 */
export function ReceiptThumb({
  invoice,
  className = "",
}: {
  invoice: InvoiceResponse;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = invoice.image_path ? receiptImageUrl(invoice) : null;

  return (
    <span className={`receipt-thumb ${className}`.trim()} aria-hidden="true">
      {src && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <FileImage
          size={14}
          strokeWidth={1.75}
          absoluteStrokeWidth
          className="text-muted"
        />
      )}
    </span>
  );
}
