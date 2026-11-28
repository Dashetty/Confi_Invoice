# 002 — Animate line-item insertion and removal

- **Status**: DONE
- **Commit**: ab50ce8
- **Severity**: MEDIUM
- **Category**: Missed opportunities
- **Estimated scope**: 2 files, ~55 lines

## Problem

`frontend/src/app/review/[id]/page.tsx:217` and `:228` add and remove line-item rows instantly:

```tsx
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
```

The row at `:406` also uses `key={index}`, so a removal cannot animate before unmount. Purpose: **preventing a jarring change**. Frequency: occasional (editing a flagged invoice). Durations are 160ms enter / 140ms exit, inside the UI budget.

## Target

Add the same easing tokens to `frontend/src/app/globals.css` `:root` if plan 001 has not already added them:

```css
:root {
  color-scheme: light;

  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
}
```

`frontend/src/app/review/[id]/page.tsx` — extend the React import and add row-ID/exiting state:

```tsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
```

```tsx
const [rowIds, setRowIds] = useState<string[]>([]);
const [removingIndex, setRemovingIndex] = useState<number | null>(null);
const removeTimerRef = useRef<number | null>(null);

useEffect(() => {
  return () => {
    if (removeTimerRef.current !== null) window.clearTimeout(removeTimerRef.current);
  };
}, []);
```

In `load()` at `:155`, after `setForm(...)`, add:

```tsx
setRowIds((nextInvoice.final_data?.line_items ?? []).map(() => crypto.randomUUID()));
setRemovingIndex(null);
```

Replace `addLineItem` with:

```tsx
function addLineItem() {
  setRowIds((current) => [...current, crypto.randomUUID()]);
  setForm((current) => ({
    ...current,
    line_items: [
      ...current.line_items,
      { description: null, quantity: null, unit_price: null, amount: null },
    ],
  }));
}
```

Replace `removeLineItem` with:

```tsx
function removeLineItem(index: number) {
  if (removingIndex !== null) return;
  setRemovingIndex(index);
  removeTimerRef.current = window.setTimeout(() => {
    setForm((current) => ({
      ...current,
      line_items: current.line_items.filter((_, itemIndex) => itemIndex !== index),
    }));
    setRowIds((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setRemovingIndex(null);
    removeTimerRef.current = null;
  }, 140);
}
```

At `:406`, change the row element to:

```tsx
{form.line_items.map((item, index) => (
  <div
    className={`line-grid line-row ${removingIndex === index ? "line-grid--exiting" : ""}`}
    key={rowIds[index] ?? index}
  >
```

At `:471`, add `disabled={removingIndex !== null}` to the remove `<button>` so only one exit runs at a time.

`frontend/src/app/globals.css` — append after `.line-grid + .line-grid` at `:563`:

```css
.line-row {
  opacity: 1;
  transform: translateY(0);
  transition: opacity 160ms var(--ease-out), transform 160ms var(--ease-out);
}

@starting-style {
  .line-row {
    opacity: 0;
    transform: translateY(4px);
  }
}

.line-row.line-grid--exiting {
  opacity: 0;
  transform: translateY(-4px);
  transition: opacity 140ms var(--ease-in-out), transform 140ms var(--ease-in-out);
}
```

Append after the global reduced-motion block at `frontend/src/app/globals.css:616`:

```css
@media (prefers-reduced-motion: reduce) {
  .line-row,
  .line-row.line-grid--exiting {
    transform: none !important;
    transition-property: opacity !important;
    transition-duration: 80ms !important;
  }
}
```

## Repo conventions to follow

- Component CSS lives in `frontend/src/app/globals.css`; do not add a CSS module.
- Shared tokens live in `:root` in the same file.
- Exemplar: `frontend/src/app/globals.css:333` uses property-specific transitions, not `transition: all`.
- React state patterns in `frontend/src/app/review/[id]/page.tsx` use `useState` + `useCallback`; match that style.
- The global reduced-motion block at `frontend/src/app/globals.css:616` uses `!important`, so scoped overrides must also use `!important` and appear after it.

## Steps

1. Confirm `--ease-out` and `--ease-in-out` exist in `frontend/src/app/globals.css`; if not, add them as shown.
2. Open `frontend/src/app/review/[id]/page.tsx`. Add `useRef` to the React import.
3. Add `rowIds`, `removingIndex`, `removeTimerRef`, and the cleanup `useEffect` beside the existing state declarations at `:148`.
4. Add the two `setRowIds`/`setRemovingIndex` lines in `load()` at `:155`.
5. Replace `addLineItem` and `removeLineItem` with the target versions.
6. Update the `.map()` row element at `:406` and the remove button at `:471`.
7. Append the `.line-row` CSS, its `@starting-style`, and the scoped reduced-motion override to `frontend/src/app/globals.css`.
8. Run the verification commands below.

## Boundaries

- Do NOT change `CleanLineItem` in `frontend/src/lib/api.ts` or add IDs to submitted form data. Row IDs are UI-only state.
- Do NOT touch the backend, review endpoint, or validation rules.
- Do NOT add dependencies.
- Do NOT animate `.line-grid--head`; only rows with `.line-row`.
- Do NOT edit the global reduced-motion block; only append the scoped override.
- If any excerpt above does not match the code you find, STOP and report drift instead of improvising.

## Verification

- **Mechanical**:
  - `cd frontend && bun run typecheck` — must pass.
  - `cd frontend && bun run build` — must pass.
- **Feel check**: open a review page with line items, click **Add Row**, then click **Remove** on a row. Confirm:
  - A new row fades in and rises 4px over 160ms; it never scales from zero.
  - A removed row fades out and lifts 4px over 140ms before it disappears.
  - Rapid double-clicks on remove do not remove two rows or restart an animation mid-flight.
  - In DevTools → Animations panel at 10% playback, the transform/opacity values match the targets and the header row stays still.
  - With `prefers-reduced-motion: reduce` enabled, rows still fade over 80ms but do not translate.
- **Done when**: add/remove transitions are visible, typecheck/build pass, and reduced motion drops movement while keeping the opacity cue.
