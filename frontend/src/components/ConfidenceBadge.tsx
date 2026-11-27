import { formatConfidence } from "@/lib/format";

interface ConfidenceBadgeProps {
  confidence: number | null | undefined;
  nullProbability?: number | null;
  flagged?: boolean;
}

export function ConfidenceBadge({
  confidence,
  nullProbability,
  flagged = false,
}: ConfidenceBadgeProps) {
  const low = confidence === null || confidence === undefined || confidence < 0.85;
  const tone = flagged || low
    ? "bg-rose-50 text-rose-700 ring-rose-200"
    : "bg-slate-50 text-slate-600 ring-slate-200";

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ring-1 ring-inset ${tone}`}
      title="Extraction confidence and null probability"
    >
      <span>c {formatConfidence(confidence)}</span>
      {nullProbability !== undefined && nullProbability !== null && (
        <span className="opacity-70">n {formatConfidence(nullProbability)}</span>
      )}
    </span>
  );
}
