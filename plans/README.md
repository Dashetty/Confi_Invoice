# Animation plans

Source edits are intentionally **not** made by `improve-animations`. Execute a plan with `improve-animations execute <plan>` or hand the plan file to an implementation agent.

All plans are stamped against commit `ab50ce8`.

| # | Title | Severity | Status |
| --- | --- | --- | --- |
| [001](./001-approval-success-toast.md) | Show an approval success toast before redirecting | MEDIUM | DONE |
| [002](./002-line-item-enter-exit.md) | Animate line-item insertion and removal | MEDIUM | DONE |
| [003](./003-review-form-entrance.md) | Fade the review form in after loading | LOW | DONE |

## Recommended execution order

1. **001 — approval success toast**. Highest leverage: it fixes a feedback gap before an instant route jump, and it establishes the shared `--ease-out` / `--ease-in-out` tokens.
2. **002 — line-item enter/exit**. Reuses the tokens from 001 and adds stable client-side row IDs for the exit transition.
3. **003 — review form entrance**. Smallest change; reuses the tokens from 001.

## Dependencies

- 002 and 003 both assume the easing tokens from 001 already exist in `frontend/src/app/globals.css`. Each plan is idempotent: if the tokens are absent, it adds them itself.
- No plan depends on another plan's component changes.
- Plans 002 and 003 both append scoped reduced-motion overrides after the global block at `frontend/src/app/globals.css:616`; do not edit that global block.
