# 003 — Fade the review form in after loading

- **Status**: DONE
- **Commit**: ab50ce8
- **Severity**: LOW
- **Category**: Missed opportunities
- **Estimated scope**: 2 files, ~20 lines

## Problem

`frontend/src/app/review/[id]/page.tsx:249` returns a loading panel, then swaps to the full fields panel at `:327` with no bridge:

```tsx
if (!invoice) {
  return (
    <div className="app-panel p-8 text-sm text-muted" role="status" aria-live="polite">
      {error ?? "Loading invoice…"}
    </div>
  );
}
```

```tsx
<section className="app-panel p-5" aria-labelledby="fields-heading">
```

Purpose: **preventing a jarring change**. Frequency: occasional (opening a review). One 180ms entrance per load, no stagger.

## Target

Add the easing tokens to `frontend/src/app/globals.css` `:root` if plan 001 has not already added them:

```css
:root {
  color-scheme: light;

  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
}
```

`frontend/src/app/review/[id]/page.tsx:327` — add one class only:

```tsx
<section className="app-panel p-5 review-form" aria-labelledby="fields-heading">
```

`frontend/src/app/globals.css` — append near the other component classes:

```css
.review-form {
  opacity: 1;
  transform: translateY(0);
  transition: opacity 180ms var(--ease-out), transform 180ms var(--ease-out);
}

@starting-style {
  .review-form {
    opacity: 0;
    transform: translateY(6px);
  }
}
```

Append after the global reduced-motion block at `frontend/src/app/globals.css:616`:

```css
@media (prefers-reduced-motion: reduce) {
  .review-form {
    transform: none !important;
    transition-property: opacity !important;
    transition-duration: 100ms !important;
  }
}
```

## Repo conventions to follow

- Component CSS lives in `frontend/src/app/globals.css`; do not add a CSS module.
- Shared tokens live in `:root` in the same file.
- Exemplar: `frontend/src/app/globals.css:333` uses property-specific transitions, not `transition: all`.
- The global reduced-motion block at `frontend/src/app/globals.css:616` uses `!important`, so scoped overrides must also use `!important` and appear after it.

## Steps

1. Confirm `--ease-out` exists in `frontend/src/app/globals.css`; if not, add the tokens as shown.
2. Open `frontend/src/app/review/[id]/page.tsx`. Change the fields `<section>` at `:327` to include `review-form`; do not change any other markup.
3. Append `.review-form`, its `@starting-style`, and the scoped reduced-motion override to `frontend/src/app/globals.css`.
4. Run the verification commands below.

## Boundaries

- Do NOT animate the receipt panel, flag alert, or status badge; only the fields section.
- Do NOT add a stagger or animate individual fields.
- Do NOT change loading/error text or fetch behavior.
- Do NOT add dependencies.
- Do NOT edit the global reduced-motion block; only append the scoped override.
- If any excerpt above does not match the code you find, STOP and report drift instead of improvising.

## Verification

- **Mechanical**:
  - `cd frontend && bun run typecheck` — must pass.
  - `cd frontend && bun run build` — must pass.
- **Feel check**: open a review page and confirm:
  - The fields panel fades in and rises 6px over 180ms once the invoice loads.
  - In DevTools → Animations panel at 10% playback, the entrance runs once per load and does not replay on field edits.
  - With `prefers-reduced-motion: reduce` enabled, the panel fades over 100ms but does not move.
- **Done when**: the load swap is bridged, typecheck/build pass, and reduced motion drops movement while keeping the opacity cue.
