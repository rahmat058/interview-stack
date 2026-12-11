---
title: Accessibility, semantic HTML, and internationalization
summary: Semantic structure, ARIA, keyboard and focus management, WCAG, accessible dialogs, and the localization details that break non-English UIs.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, accessibility, a11y, aria, wcag, i18n, rtl]
objectives:
  - Use semantic HTML before reaching for ARIA
  - Manage keyboard navigation and focus in dialogs and menus
  - Test with automated tools and a keyboard
  - Internationalize dates, numbers, plurals, and RTL layouts
---

## Overview

Accessibility is how well a UI works for people using keyboards, screen readers, magnification, voice control, or reduced motion. Internationalization is how well it works outside one locale. Both are product requirements that are much cheaper to design in than to retrofit.

## The accessibility tree

```mermaid title="From DOM to assistive technology"
flowchart LR
  DOM[DOM] --> A11yTree[Accessibility tree]
  A11yTree --> ScreenReader[Screen reader]
  A11yTree --> Keyboard[Keyboard navigation]
  Semantics[Semantic HTML] --> A11yTree
  Labels[Labels and descriptions] --> A11yTree
```

## Semantic HTML first

Use the native element that already has the behavior and semantics:

- `<button>` for actions, `<a href>` for navigation.
- `<nav>`, `<main>`, `<header>`, `<footer>`, `<section>` for landmarks.
- `<label>` tied to an input, `<fieldset>`/`<legend>` for groups.
- `<table>` for tabular data, not layout.
- `<dialog>` or a well-tested component for modals.

ARIA fixes gaps; it does not add behavior. A `<div role="button">` still needs keyboard handling, focus styles, and activation semantics. Prefer the native element.

## Keyboard and focus

- Every interactive element must be reachable with `Tab`.
- Use `Enter`/`Space` for activation, arrow keys for composite widgets.
- Keep a visible focus indicator; never remove it without a replacement.
- Trap focus inside a modal, restore it to the trigger on close.
- Provide a skip link to the main content.
- Respect `prefers-reduced-motion`.

```tsx title="components/confirm-dialog.tsx"
import { useEffect, useRef } from "react";

export function ConfirmDialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      onClose={onClose}
      onCancel={onClose}
    >
      <h2 id="confirm-title">{title}</h2>
      {children}
      <button type="button" onClick={onClose}>
        Cancel
      </button>
    </dialog>
  );
}
```

Native `<dialog>` gives focus trapping and Escape behavior. If you build a custom modal, you must implement those yourself.

## Labels, contrast, and media

- Give every image meaningful `alt` text, or `alt=""` when decorative.
- Do not rely on color alone; add text or icons.
- Meet WCAG AA contrast (4.5:1 for normal text, 3:1 for large text).
- Caption video and provide transcripts.
- Use `aria-live` for status updates that are not focus changes.

## WCAG and testing

WCAG levels are A, AA, and AAA. Most teams target AA. Test with:

- Axe or Lighthouse for automated issues.
- Keyboard-only navigation for every flow.
- A screen reader for critical paths.
- Zoom to 200% and narrow viewports.

Automated tools catch only a fraction of problems; manual keyboard and screen-reader checks are required.

## Internationalization

- Extract strings into locale files; never concatenate sentences from fragments.
- Use `Intl.DateTimeFormat`, `Intl.NumberFormat`, and `Intl.PluralRules` instead of manual formatting.
- Support RTL with logical CSS properties (`margin-inline-start`, `padding-inline-end`) rather than left/right.
- Route by locale (`/en/...`, `/ar/...`) and set `dir="rtl"` on the document.
- Plan a translation workflow: source strings, review, versioning, and fallback locale.

```ts title="i18n/format.ts"
const amount = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const date = new Intl.DateTimeFormat("ja-JP", { dateStyle: "long" });
const plural = new Intl.PluralRules("ar");

export function formatCart(totalMinor: number) {
  return amount.format(totalMinor / 100);
}

export function formatDate(value: Date) {
  return date.format(value);
}

export function itemLabel(count: number) {
  return plural.select(count) === "one" ? "item" : "items";
}
```

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Semantic HTML | Free accessibility and SEO | Less control over markup |
| ARIA | Fills native gaps | Easy to misuse |
| Native dialog | Built-in focus handling | Styling constraints |
| Intl APIs | Correct locales | Slightly larger bundles |
| Logical CSS | RTL support | Requires discipline |

## Common mistakes

- Using `div` with click handlers instead of buttons.
- Removing focus outlines without a visible replacement.
- `alt="image"` on every image.
- Concatenating translated fragments into sentences.
- Hard-coding `left`/`right` and breaking RTL layouts.

## Key takeaways

- Semantic HTML is the foundation; ARIA is a patch.
- Keyboard and focus management are part of the component contract.
- Use `Intl` APIs and logical CSS for localization.
- Test with a keyboard and a screen reader, not only an automated audit.

## Next

Read [Frontend testing and monitoring](/topics/testing-and-monitoring) to keep accessibility and regressions covered.
