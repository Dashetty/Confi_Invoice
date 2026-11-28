import { ConfidenceMeter } from "@/components/ConfidenceMeter";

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
  return (
    <ConfidenceMeter
      confidence={confidence}
      nullProbability={nullProbability}
      flagged={flagged}
    />
  );
}
