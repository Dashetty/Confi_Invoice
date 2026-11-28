import { formatConfidence } from "@/lib/format";

export type ConfidenceTone = "approved" | "review" | "failed" | "unknown";

export const CONFIDENCE_THRESHOLD = 0.85;
const REVIEW_THRESHOLD = 0.7;
const SEGMENTS = 5;

export function confidenceTone(
  confidence: number | null | undefined,
): ConfidenceTone {
  if (
    confidence === null ||
    confidence === undefined ||
    !Number.isFinite(confidence)
  ) {
    return "unknown";
  }
  if (confidence >= CONFIDENCE_THRESHOLD) return "approved";
  if (confidence >= REVIEW_THRESHOLD) return "review";
  return "failed";
}

interface ConfidenceMeterProps {
  confidence: number | null | undefined;
  nullProbability?: number | null;
  flagged?: boolean;
  /** Human name used in the accessible label, e.g. "Total". */
  label?: string;
  className?: string;
}

/**
 * Visual confidence: five segments plus the percentage.
 * Fill count and the numeric value carry the meaning, so colour is never the
 * only signal.
 */
export function ConfidenceMeter({
  confidence,
  nullProbability,
  flagged = false,
  label,
  className = "",
}: ConfidenceMeterProps) {
  const tone = confidenceTone(confidence);
  const effectiveTone = flagged ? "failed" : tone;
  const hasValue = tone !== "unknown";
  const clamped = hasValue
    ? Math.max(0, Math.min(1, confidence as number))
    : 0;
  const filled = hasValue ? Math.round(clamped * SEGMENTS) : 0;
  const percent = hasValue ? `${Math.round(clamped * 100)}%` : "—";
  const nullText =
    nullProbability === undefined || nullProbability === null
      ? null
      : `${Math.round(nullProbability * 100)}%`;
  const accessible = [
    label ? `${label}:` : null,
    hasValue
      ? `confidence ${formatConfidence(confidence)}`
      : "no confidence score",
    nullText ? `null probability ${nullText}` : null,
    flagged ? "flagged for review" : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <span
      className={`confidence-meter confidence-meter--${effectiveTone} ${className}`.trim()}
      role="img"
      aria-label={accessible}
      title={accessible}
    >
      <span className="confidence-meter__bars" aria-hidden="true">
        {Array.from({ length: SEGMENTS }, (_, index) => (
          <span
            key={index}
            className={`confidence-meter__seg${index < filled ? " is-filled" : ""}`}
          />
        ))}
      </span>
      <span className="confidence-meter__value mono" aria-hidden="true">
        {percent}
      </span>
    </span>
  );
}
