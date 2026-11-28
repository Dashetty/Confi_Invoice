# 001 — Show an approval success toast before redirecting

- **Status**: DONE
- **Commit**: ab50ce8
- **Severity**: MEDIUM
- **Category**: Missed opportunities
- **Estimated scope**: 2 files, ~35 lines

## Problem

`frontend/src/app/review/[id]/page.tsx:236` — saving and navigating happen in the same tick, so the user gets no confirmation that the approval landed:

```tsx
async function approve() {
  setSaving(true);
  setError(null);
  try {
    await api.reviewInvoice(id, form);
    setSaved(true);
    router.push("/");
  } catch (saveError) {
    setError(errorMessage(saveError));
  } finally {
    setSaving(false);
  }
}
```

The route jump at `:242` is a jarring state change. Purpose: **feedback** and **preventing a jarring change**. Frequency: occasional (one approval at a time). This passes the 200ms toast budget.

## Target

Add two shared easing tokens to `frontend/src/app/globals.css` inside `:root` (currently at `:32`) if they are not already present:

```css
:root {
  color-scheme: light;

  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
  /* existing palette tokens stay unchanged */
}
```

`frontend/src/app/review/[id]/page.tsx` — hold the redirect for 240ms so the 200ms entrance completes, then navigate:

```tsx
const [toastVisible, setToastVisible] = useState(false);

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
```

Render this immediately before the final `</div>` of the page root (after the two-column grid):

```tsx
{toastVisible && (
  <div className="approval-toast" role="status" aria-live="polite">
    Invoice approved
  </div>
)}
```

`frontend/src/app/globals.css` — append near the other component classes:

```css
.approval-toast {
  position: fixed;
  bottom: 24px;
  left: 50%;
  z-index: 50;
  transform: translateX(-50%) translateY(0);
  opacity: 1;
  border: 1px solid var(--border-dark);
  border-radius: var(--radius-panel);
  background: var(--bg-dark);
  color: var(--text-on-dark);
  padding: 10px 16px;
  font-size: 0.8125rem;
  font-weight: 600;
  transition: transform 200ms var(--ease-out), opacity 200ms var(--ease-out);
}

@starting-style {
  .approval-toast {
    transform: translateX(-50%) translateY(12px);
    opacity: 0;
  }
}
```

Append a scoped override **after** the existing reduced-motion block at `frontend/src/app/globals.css:616`, because that block uses `!important`:

```css
@media (prefers-reduced-motion: reduce) {
  .approval-toast {
    transform: translateX(-50%) translateY(0) !important;
    transition-property: opacity !important;
    transition-duration: 120ms !important;
  }
}
```

There is no exit animation: the `router.push` unmount is the exit. Do not add a longer dwell than 240ms.

## Repo conventions to follow

- Custom component classes live in `frontend/src/app/globals.css` after the `@theme` block; do not create a CSS module.
- Shared tokens live in `:root` in the same file.
- Exemplar: `frontend/src/app/globals.css:333` uses a short, property-specific transition (`background-color 120ms ease-out, border-color 120ms ease-out, transform 120ms ease-out`). Match that property-specific style; never use `transition: all`.
- Reduced motion is handled in `frontend/src/app/globals.css:616`; append a scoped override rather than editing that global block.

## Steps

1. Open `frontend/src/app/globals.css`. Add `--ease-out` and `--ease-in-out` to `:root` if absent. Stop if they already exist with different values; use the existing values instead.
2. Open `frontend/src/app/review/[id]/page.tsx`. Add `const [toastVisible, setToastVisible] = useState(false);` beside the existing `saved` state at `:153`.
3. Replace the body of `approve()` at `:236` with the target version above. Keep the catch/finally behavior exactly as shown.
4. Insert the toast markup as the last child of the page root `<div>` (the one that starts at `:273`).
5. Append `.approval-toast`, its `@starting-style`, and the scoped reduced-motion override to `frontend/src/app/globals.css`.
6. Run the verification commands below.

## Boundaries

- Do NOT touch backend files, `frontend/src/lib/api.ts`, routing, or review submission semantics.
- Do NOT change the saved-data shape or add dependencies.
- Do NOT edit the global `@media (prefers-reduced-motion: reduce)` block; only append the scoped override.
- Do NOT increase the redirect delay beyond 240ms.
- If any excerpt above does not match the code you find, STOP and report drift instead of improvising.

## Verification

- **Mechanical**:
  - `cd frontend && bun run typecheck` — must pass.
  - `cd frontend && bun run build` — must pass.
- **Feel check**: run the UI, open an invoice in review, click **Approve & Save**, and confirm:
  - A dark toast appears at the bottom centre before the route changes.
  - In DevTools → Animations panel at 10% playback, the toast rises 12px and fades in over 200ms; it does not scale from zero.
  - The dashboard appears after the toast has finished entering, not before.
  - With DevTools → Rendering → `prefers-reduced-motion: reduce` enabled, the toast still fades in over 120ms but does not move.
- **Done when**: approval always shows the toast before navigation, typecheck/build pass, and reduced motion drops movement while keeping the opacity cue.
