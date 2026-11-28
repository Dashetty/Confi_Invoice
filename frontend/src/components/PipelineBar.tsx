interface PipelineBarProps {
  autoApproved: number;
  needsReview: number;
  approved: number;
}

/**
 * One stacked bar for the routing outcome of every processed invoice.
 * Counts and percentages are rendered as text beside the bar.
 */
export function PipelineBar({
  autoApproved,
  needsReview,
  approved,
}: PipelineBarProps) {
  const segments = [
    {
      key: "auto",
      label: "Auto-approved",
      value: autoApproved,
      className: "is-auto",
    },
    {
      key: "review",
      label: "Needs review",
      value: needsReview,
      className: "is-review",
    },
    {
      key: "approved",
      label: "Approved",
      value: approved,
      className: "is-approved",
    },
  ];
  const total = autoApproved + needsReview + approved;
  const summary =
    total === 0
      ? "No invoices processed yet"
      : segments.map((segment) => `${segment.label} ${segment.value}`).join(", ");

  return (
    <div className="pipeline-summary">
      <div className="pipeline-bar" role="img" aria-label={summary}>
        {total === 0 ? (
          <span className="pipeline-bar__empty" />
        ) : (
          segments
            .filter((segment) => segment.value > 0)
            .map((segment) => (
              <span
                key={segment.key}
                className={`pipeline-bar__seg ${segment.className}`}
                style={{ flexGrow: segment.value }}
              />
            ))
        )}
      </div>

      <ul className="pipeline-legend">
        {segments.map((segment) => (
          <li key={segment.key} className="pipeline-legend__item">
            <span
              className={`pipeline-legend__dot ${segment.className}`}
              aria-hidden="true"
            />
            <span className="pipeline-legend__label">{segment.label}</span>
            <span className="pipeline-legend__value mono">{segment.value}</span>
            {total > 0 && (
              <span className="pipeline-legend__pct mono">
                {Math.round((segment.value / total) * 100)}%
              </span>
            )}
          </li>
        ))}
      </ul>

      {total === 0 && (
        <span className="pipeline-legend__empty">No invoices processed</span>
      )}
    </div>
  );
}
