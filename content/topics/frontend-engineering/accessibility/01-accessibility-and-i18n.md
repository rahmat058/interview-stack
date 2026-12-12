---
title: Accessibility, semantic HTML, and internationalization
summary: How the accessibility tree is built from the DOM, semantic structure, ARIA done sparingly, keyboard and focus management, accessible dialogs and forms, WCAG testing, and the localization details — plurals, currency, bidi, RTL, text expansion — that break non-English UIs.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, accessibility, a11y, aria, wcag, i18n, rtl, intl, react, nextjs]
objectives:
  - Use semantic HTML before reaching for ARIA
  - Manage keyboard navigation and focus in dialogs, forms, and route changes
  - Meet WCAG 2.2 AA and verify it with automated and manual testing
  - Internationalize dates, numbers, plurals, and RTL layouts
  - Instrument accessibility and localization regressions as production signals
---

## Overview

Accessibility is how well a UI works for people using keyboards, screen readers, magnification, voice control, or reduced motion. Internationalization is how well it works outside one locale. Both are product requirements that are much cheaper to design in than to retrofit.

The production scenario in this lesson is `shop.example.com` going through two changes in the same quarter. First, an enterprise contract requires WCAG 2.2 AA, which the sales team signed against a VPAT the engineering team had never read. Second, the storefront launches `de-DE` and `ar-AE`, which means German text that is roughly 30% longer than the English string it replaces and an Arabic layout that has to mirror horizontally.

The audit that followed found nothing exotic. A date picker was a `div` with a click handler, so it could not be opened from a keyboard. Focus was lost on every client-side route change, so a screen-reader user landed back at the top of the document after each navigation. The secondary button text measured 3.1:1 against white, below the 4.5:1 requirement for normal text. Every image had `alt="image"`. The German build printed prices as `129,00 $` because the currency code was hard-coded, and the Arabic build rendered a drawer off-canvas to the left because the CSS said `margin-left`.

The numbers make the business case: 8% of sessions use a keyboard or screen reader, checkout conversion for those sessions was 22 points below the site average, and the German launch shipped with a horizontal scrollbar on 100% of product pages because a fixed `width: 320px` could not hold the translated label.

## What semantic markup and i18n primitives do — and what they do not do

| They solve | Why it matters |
| --- | --- |
| Exposing role, name, state, and value to assistive technology | A screen reader can announce what a control is and whether it is pressed or disabled |
| Native keyboard behavior for buttons, links, inputs, and dialogs | Focus order, activation keys, and Escape handling come for free |
| Landmark structure | Users jump between navigation, main content, and search instead of tabbing the whole page |
| Programmatic labels and descriptions | Voice control can say "click Email" and the control is found |
| Correctly formatted dates, numbers, plurals, and currency | A German user reads `129,00 €`, not `129.00 $` |
| Direction-aware layout | RTL locales mirror without a second stylesheet |
| Locale routing and the `lang` attribute | Search engines, screen readers, and hyphenation all use the language |

| They do not solve by themselves | Use instead |
| --- | --- |
| Missing keyboard support in a custom widget | Native elements, or explicit key handling plus focus management |
| A focus trap and focus restoration in a custom modal | The native `dialog` element or a tested dialog primitive |
| Contrast failures in a brand palette | Token changes reviewed for contrast, not a CSS patch per component |
| A misleading accessible name | An author who understands the flow, not `aria-label` sprinkled on divs |
| Translation quality | A translation workflow with review and in-context screenshots |
| Sentence-level grammar in other languages | ICU messages with placeholders, not concatenated fragments |
| Layout survival for longer strings | Flexible layouts, `min-width: 0`, and `dir`-aware spacing |
| Compliance sign-off | Manual testing with real assistive technology, not an axe score |

> [!INFO]
> ARIA changes the accessibility tree; it never changes behavior. A `div` with `role="button"` still has no focus, no `Enter` or `Space` activation, and no disabled state. The rule is to use the native element first, and to add ARIA only where the platform has no equivalent — a tablist, a combobox, a live region.

## How it works

### The accessibility tree is built from the DOM

The browser parses HTML into a DOM, then computes a parallel **accessibility tree** from it. Each node in that tree exposes a role, an accessible name, a description, a state, and a value. Assistive technology reads this tree through a platform API, not through your markup — which is why a `<div>` that "looks like a button" is invisible as a button to a screen reader.

The accessible name is computed by a fixed precedence: `aria-labelledby`, then `aria-label`, then the associated `<label>`, then the element's content, then `title` as a last resort. That order explains two common bugs: an `aria-label` that overrides visible text (breaking voice control, which matches the visible string), and a label that wraps an input but is styled with `display: contents` in a way that drops the association.

### Focus is a separate graph

Focus is separate from the accessibility tree. An element can be perfectly described and still be unreachable, because it is not in the tab order — or reachable and still be unusable, because focus moves somewhere invisible. Accessibility work is therefore two graphs: **what is announced** and **where focus goes**.

```mermaid title="From DOM to assistive technology"
flowchart LR
  DOM[DOM] --> A11yTree[Accessibility tree]
  A11yTree --> ScreenReader[Screen reader]
  A11yTree --> Keyboard[Keyboard navigation]
  Semantics[Semantic HTML] --> A11yTree
  Labels[Labels and descriptions] --> A11yTree
```

```mermaid title="Focus flow for a modal confirm dialog"
sequenceDiagram
  participant U as Keyboard user
  participant T as Trigger button
  participant D as Dialog
  participant A as Assistive technology
  U->>T: Press Enter on Delete account
  T->>D: showModal moves focus into the dialog
  D-->>A: Role dialog with the heading as its name
  U->>D: Tab cycles inside the dialog only
  U->>D: Press Escape
  D->>T: close returns focus to the trigger
  Note over T,D: Native dialog handles the trap Escape and restore
```

## Semantic HTML first

Use the native element that already has the behavior and semantics:

- `<button>` for actions, `<a href>` for navigation.
- `<nav>`, `<main>`, `<header>`, `<footer>`, `<section>` for landmarks.
- `<label>` tied to an input, `<fieldset>`/`<legend>` for groups.
- `<table>` for tabular data, not layout.
- `<dialog>` or a well-tested component for modals.

ARIA fixes gaps; it does not add behavior. A `<div role="button">` still needs keyboard handling, focus styles, and activation semantics. Prefer the native element.

The distinction between a link and a button is not cosmetic: a link is activated by `Enter` and can be opened in a new tab, a button is activated by `Enter` or `Space` and is announced as an action. A "button" that navigates confuses both keyboard users and assistive technology, and it breaks the browser's own affordances.

## Keyboard and focus

- Every interactive element must be reachable with `Tab`.
- Use `Enter`/`Space` for activation, arrow keys for composite widgets.
- Keep a visible focus indicator; never remove it without a replacement.
- Trap focus inside a modal, restore it to the trigger on close.
- Provide a skip link to the main content.
- Respect `prefers-reduced-motion`.

Two rules that come up in every audit but are rarely written down: **focus must survive a route change** — in a client-side app, move focus to the new page's `<h1>` or to a container with `tabIndex={-1}` and announce the navigation — and **focus must be visible against every background**, which in practice means a focus ring drawn with `outline` plus `outline-offset`, not a `box-shadow` that a parent's `overflow: hidden` can clip.

```tsx tab="React" group="dialog" groupTitle="An accessible dialog in React and Next.js"
import { useEffect, useId, useRef } from "react";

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
  // A unique id per instance: two dialogs on one page must not share a label id.
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} aria-labelledby={titleId} onClose={onClose} onCancel={onClose}>
      <h2 id={titleId}>{title}</h2>
      {children}
      <button type="button" onClick={onClose}>
        Cancel
      </button>
    </dialog>
  );
}
```

```tsx tab="Next.js" group="dialog"
"use client";

// app/account/delete-account-dialog.tsx
// The App Router renders this on the server first, so the markup must be
// accessible before hydration; the client component only adds the modal behavior.
import { useEffect, useId, useRef } from "react";

export function DeleteAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog ref={ref} aria-labelledby={titleId} aria-describedby={`${titleId}-body`} onClose={onClose}>
      <h2 id={titleId}>Delete account</h2>
      <p id={`${titleId}-body`}>This removes order history and cannot be undone.</p>
      <form action="/api/account/delete" method="post">
        {/* The destructive action is labelled by its outcome, not by "OK". */}
        <button type="submit">Delete my account</button>
        <button type="button" onClick={onClose}>
          Keep my account
        </button>
      </form>
    </dialog>
  );
}
```

Native `<dialog>` gives focus trapping and Escape behavior. If you build a custom modal, you must implement those yourself.

## Accessible forms and error handling

The failure mode that costs conversions is an error a screen reader never announces. Two properties fix most of it: every field has a programmatic label, and each error is referenced by `aria-describedby` from the field it belongs to, with `aria-invalid` set while it is wrong. A summary at the top of the form is a live region so it is announced even when focus stays in the field.

```tsx tab="React" group="forms" groupTitle="Accessible validation in React and Next.js"
import { useId, useState } from "react";

export function EmailField({ onValid }: { onValid: (email: string) => void }) {
  const id = useId();
  const errorId = `${id}-error`;
  const [error, setError] = useState<string | null>(null);

  return (
    <div>
      <label htmlFor={id}>Email</label>
      <input
        id={id}
        name="email"
        type="email"
        autoComplete="email"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        onBlur={(event) => {
          const value = event.target.value;
          setError(value.includes("@") ? null : "Enter an email like ada@example.com");
          if (value.includes("@")) onValid(value);
        }}
      />
      {/* The message is next to the field and announced when it appears. */}
      <p id={errorId} role="alert" hidden={!error}>
        {error}
      </p>
    </div>
  );
}
```

```tsx tab="Next.js" group="forms"
// app/checkout/address-form.tsx — a Server Action form that still works
// without JavaScript, so every message must exist in the HTML.
import { updateAddress } from "./actions";

export function AddressForm({ errors }: { errors: Record<string, string> }) {
  return (
    <form action={updateAddress} noValidate>
      <div role="alert" aria-live="assertive">
        {errors.summary ? <p>{errors.summary}</p> : null}
      </div>

      <label htmlFor="postcode">Postcode</label>
      <input
        id="postcode"
        name="postcode"
        autoComplete="postal-code"
        aria-invalid={Boolean(errors.postcode)}
        aria-describedby={errors.postcode ? "postcode-error" : undefined}
      />
      {errors.postcode ? <p id="postcode-error">{errors.postcode}</p> : null}

      <button type="submit">Save address</button>
    </form>
  );
}
```

> [!WARNING]
> `role="alert"` and `aria-live="assertive"` interrupt whatever the screen reader is currently speaking, so an error summary that is rendered on every page load shouts an empty message before the user has done anything. Use `aria-live="polite"` for status, render the alert node only when there is content to announce, and never place an assertive region around the whole form — it turns every keystroke into an interruption.

## Labels, contrast, and media

- Give every image meaningful `alt` text, or `alt=""` when decorative.
- Do not rely on color alone; add text or icons.
- Meet WCAG AA contrast (4.5:1 for normal text, 3:1 for large text).
- Caption video and provide transcripts.
- Use `aria-live` for status updates that are not focus changes.

`alt="image"` is worse than `alt=""`: it adds noise to the reading order and says nothing. A decorative icon gets `alt=""` and `aria-hidden`, an informative icon gets a name that matches what the user needs to know, and an icon inside a labelled button is always decorative because the button already carries the name.

Contrast is a token problem. If the secondary text color on white is 3.1:1, the fix belongs in the design token — otherwise 40 components inherit the same failure and 40 pull requests fix it slightly differently.

## WCAG and testing

WCAG levels are A, AA, and AAA. Most teams target AA. Test with:

- Axe or Lighthouse for automated issues.
- Keyboard-only navigation for every flow.
- A screen reader for critical paths.
- Zoom to 200% and narrow viewports.

Automated tools catch only a fraction of problems; manual keyboard and screen-reader checks are required.

```ts tab="Component test" group="a11y-test" groupTitle="Automated coverage plus a keyboard walkthrough"
// Vitest plus jest-axe: the assertion runs on rendered DOM, so it catches
// missing labels, invalid ARIA, and duplicate ids at the component level.
import { render } from "@testing-library/react";
import { axe } from "jest-axe";
import { expect, test } from "vitest";
import { AddressForm } from "./address-form";

test("address form has no detectable violations", async () => {
  const { container } = render(<AddressForm errors={{ postcode: "Required" }} />);
  expect(await axe(container)).toHaveNoViolations();
});
```

```ts tab="Playwright" group="a11y-test"
// e2e/checkout-keyboard.spec.ts — role based locators plus a pure keyboard path.
import { expect, test } from "@playwright/test";

test("checkout works without a mouse", async ({ page }) => {
  await page.goto("/cart");
  await page.getByRole("button", { name: "Checkout" }).focus();
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeFocused();

  await page.keyboard.press("Escape");
  // Focus must return to the control that opened the dialog.
  await expect(page.getByRole("button", { name: "Checkout" })).toBeFocused();
});
```

The keyboard test is the highest-value test in the suite because it exercises the same code path a screen reader uses for navigation. Run it in CI on the critical flows, and keep a manual screen-reader pass — NVDA on Windows and VoiceOver on macOS — for anything that changes structure.

## Internationalization

- Extract strings into locale files; never concatenate sentences from fragments.
- Use `Intl.DateTimeFormat`, `Intl.NumberFormat`, and `Intl.PluralRules` instead of manual formatting.
- Support RTL with logical CSS properties (`margin-inline-start`, `padding-inline-end`) rather than left/right.
- Route by locale (`/en/...`, `/ar/...`) and set `dir="rtl"` on the document.
- Plan a translation workflow: source strings, review, versioning, and fallback locale.

The subtle part is pluralization. English has two categories; Arabic has six, and Polish and Russian have a few/many split that a ternary cannot express. `Intl.PluralRules` returns a category, and the locale's message supplies the sentence for each category.

```ts tab="React" group="format" groupTitle="Locale aware formatting in React and Next.js"
// src/i18n/format.ts — one formatter per locale, built once and reused.
const amount = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const date = new Intl.DateTimeFormat("ja-JP", { dateStyle: "long" });
const plural = new Intl.PluralRules("ar");

export function formatCart(totalMinor: number) {
  return amount.format(totalMinor / 100);
}

export function formatDate(value: Date) {
  return date.format(value);
}

// The message comes from the locale file keyed by plural category, because
// Arabic needs zero, one, two, few, many, and other.
const itemsMessage: Record<Intl.LDMLPluralRule, string> = {
  zero: "لا عناصر",
  one: "عنصر واحد",
  two: "عنصران",
  few: "{count} عناصر",
  many: "{count} عنصرًا",
  other: "{count} عنصر",
};

export function itemLabel(count: number) {
  const template = itemsMessage[plural.select(count)];
  return template.replace("{count}", new Intl.NumberFormat("ar").format(count));
}
```

```tsx tab="Next.js" group="format"
// app/[locale]/cart/page.tsx — the locale segment is the routing contract,
// and formatting happens on the server so nothing depends on the browser locale.
import { notFound } from "next/navigation";

const locales = ["en", "de", "ar"] as const;

export default async function CartPage({
  params,
}: {
  params: { locale: string };
}) {
  if (!locales.includes(params.locale as (typeof locales)[number])) notFound();

  const total = await getCartTotal();
  const price = new Intl.NumberFormat(params.locale, {
    style: "currency",
    currency: params.locale === "de" ? "EUR" : "AED",
  }).format(total / 100);

  return (
    <main dir={params.locale === "ar" ? "rtl" : "ltr"} lang={params.locale}>
      <h1>Cart</h1>
      <p>{price}</p>
    </main>
  );
}
```

Two bidi details break more Arabic layouts than anything else. First, `dir="auto"` on a container that holds user-generated text lets the browser choose the direction from the first strong character — right for a merchant's note, wrong for a product title that should follow the UI. Second, mixed-direction text needs `<bdi>` isolation, or a Latin SKU in an Arabic sentence visually reorders the surrounding punctuation.

## Production notes

- **Route by locale, and tell crawlers.** A `/de/` and an `/ar/` path, a `hreflang` alternate per locale, and a canonical URL per page. A cookie-only locale switcher makes one URL hold six languages and loses the SEO you paid for.
- **Translation pipeline.** Source strings in the repository, a translation management system for review, a versioned pull request back, and a fallback locale so a missing key renders English rather than the raw key.
- **Pseudo-localization in CI.** A build with accented, 30% longer strings catches truncated labels and fixed widths before the German launch does.
- **Text expansion and layout.** German and Finnish run long, Japanese and Korean are short but need different line breaking. Avoid fixed heights and `width` on labels; allow wrapping and `min-width: 0` in flex children.
- **Fonts.** Subset per script, preload the primary face, and accept that Arabic and CJK subsets are large — a variable font or a `unicode-range` split keeps the first paint small.
- **Dates and time zones.** Format in the user's locale and render times in their zone; a date rendered on the server in UTC and hydrated in the browser's locale is a hydration mismatch waiting to be reported.
- **Focus on route change.** Announce the new view, move focus, and keep the skip link as the first tab stop. This is the single most common accessibility regression in a client-rendered app.
- **Reduced motion and zoom.** Honor `prefers-reduced-motion`, and test at 200% zoom and 320px width; reflow at 400% is a WCAG 2.2 requirement.
- **Language attribute.** Set `lang` on the document and on any inline passage in another language, or the screen reader will pronounce German with an English voice.

## Bottlenecks

- **The manual audit queue.** Keyboard and screen-reader passes do not scale with releases; without automated checks in CI, one specialist becomes the gate for every pull request.
- **Design-system review.** Every contrast and focus decision routes through the primitive owners, so an unstaffed design system stalls accessibility fixes behind feature work.
- **Translation turnaround.** String changes ship at the speed of the slowest locale; a hard-coded date format in a component bypasses the pipeline and ships monolingual.
- **Message bundle size.** Loading every locale into the client bundle doubles or triples the JavaScript for a feature; load per route and per locale.
- **ICU message complexity.** Rich plural and select messages are more expensive to evaluate and much harder to review than a flat string.
- **Locale QA matrix.** Three locales times two directions times four viewports is a testing surface nobody covers by hand; prioritize the money paths.
- **Font payload.** Arabic and CJK subsets are large; the LCP text can wait on a font that was not preloaded.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Semantic HTML | Free accessibility and SEO | Less control over markup |
| ARIA | Fills native gaps | Easy to misuse |
| Native dialog | Built-in focus handling | Styling constraints |
| Intl APIs | Correct locales | Slightly larger bundles |
| Logical CSS | RTL support | Requires discipline |
| A tested headless dialog primitive | Full styling control | Behavior must be maintained and tested |
| Runtime locale detection | No duplicated URLs | SEO loss and cache fragmentation |
| Locale-prefixed routes | Indexable, cacheable, shareable | One build artifact per locale |
| Client-side translation | Instant language switch | Bundle weight and a flash of the fallback |
| Server-side translation | Small client bundle | A request per locale and slower switches |

## Common mistakes

- Using `div` with click handlers instead of buttons.
- Removing focus outlines without a visible replacement.
- `alt="image"` on every image.
- Concatenating translated fragments into sentences.
- Hard-coding `left`/`right` and breaking RTL layouts.
- Adding `aria-label` to an element that already has visible text, so voice control cannot match what the user sees.
- Building a modal with `position: fixed` and forgetting the focus trap, the Escape handler, and the restore.
- Moving focus on route change without announcing it, so the screen reader stays silent.
- Formatting currency by hard-coding the symbol, which produces `129,00 $` in Germany.
- Translating plurals with an `if (count === 1)` check in a language with six plural categories.
- Shipping an axe-clean page that is still unusable by keyboard, because axe cannot see the focus order.

## Metrics to watch

- Automated violation count by rule and route, tracked per release; the goal is zero new violations, not a perfect score.
- Keyboard-only completion rate for the money paths: cart, checkout, address, payment.
- Contrast pass rate for text and icon tokens, checked where the token is defined.
- Share of interactive elements with a visible focus style, audited per route.
- Screen-reader sign-off coverage: the percentage of critical flows manually tested per release cycle.
- Translation coverage per locale, plus missing-key and fallback-locale rates in production.
- Text expansion overflow bugs, measured as horizontal scroll appearing on a route at 320px.
- Locale-level p75 LCP, INP, and CLS, because a font split can make one locale slower than the rest.
- Accessibility-related support tickets and checkout abandonment for assistive-technology sessions, which is the number the business actually cares about.

## Key takeaways

- Semantic HTML is the foundation; ARIA is a patch.
- Keyboard and focus management are part of the component contract.
- Use `Intl` APIs and logical CSS for localization.
- Test with a keyboard and a screen reader, not only an automated audit.
- The accessible name, the focus order, and the live regions are the three things an audit finds first.
- Plural categories and text expansion are the two localization bugs that ship most often.
- Accessibility regressions are production regressions: measure them per release, not per audit.

## Next

Read [Frontend testing and monitoring](/topics/testing-and-monitoring) to keep accessibility and regressions covered.
