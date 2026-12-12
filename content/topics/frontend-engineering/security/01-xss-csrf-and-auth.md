---
title: "Frontend security: XSS, CSRF, CSP, and token handling"
summary: Browser threat models, output encoding and sanitizing rich HTML, CSRF defenses with SameSite and tokens, a nonce based content security policy, secure cookie and OAuth PKCE flows, JWT storage, and the supply-chain checks that keep third-party code from owning your DOM.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, security, xss, csrf, csp, oauth, jwt, cookies, trusted-types, supply-chain]
objectives:
  - Explain XSS and CSRF with a concrete attack path and the control that stops each step
  - Sanitize rich HTML at the right layer and render everything else as text
  - Choose a token storage and auth flow that matches the threat model
  - Apply CSP, security headers, and cookie flags without breaking the app or the CDN
  - Treat third-party scripts and dependencies as attack surface
  - Instrument CSP violations, auth failures, and sanitizer rejections as production signals
---

## Overview

The browser is a hostile execution environment: it runs code from your app, your dependencies, your CDN, and third-party widgets. Frontend security is about limiting what that code can do and making sure user input never becomes executable code.

The production scenario in this lesson is `shop.example.com` and the merchant support console at `admin.shop.example.com`. The console has 240 support agents, the storefront handles 12,000 orders a day, and both apps share an SSO session. Two incidents in one week set the agenda.

**The XSS incident.** Merchants can leave fulfilment notes on an order. The console rendered those notes with `dangerouslySetInnerHTML` because an agent had asked for line breaks to be preserved. A merchant account submitted a note containing an image tag with a broken `src` and an error handler that ran a script. The script read the access token from `localStorage`, posted it to a collector host, and then used the stolen token from the attacker's own machine to change payout details on 4,100 orders. Every one of those requests was authorized, correctly, as the compromised agent. The window between the first agent opening the order and the payout changes being detected was eleven minutes; nobody was watching privileged-action rate.

**The CSRF incident.** The same week, a migration moved the console from a header token to a session cookie. The new cookie shipped without `SameSite`, so a state-changing `POST /account/email` accepted a cross-site form submission that changed an account address. The cookie was `HttpOnly`, which is exactly why the attacker used CSRF instead of XSS: `HttpOnly` blocks reading the cookie, not sending it.

Both incidents are addressed by decisions in this lesson: the render path, the cookie attributes, the CSRF check, the CSP that would have blocked the injected handler, and a token lifetime that shrinks the value of a stolen credential from days to minutes.

## What browser security controls do — and what they do not do

Every control here operates in one of three places: **how bytes become DOM**, **what the browser will attach to a request**, and **what a compromised script can reach**.

| Control | Stops | Cost |
| --- | --- | --- |
| Framework escaping in JSX | Text turned into markup | Nothing; it is the default |
| Context-aware output encoding | HTML, attribute, and URL injection | Discipline at every custom render path |
| A maintained sanitizer such as DOMPurify | Active content inside allowed rich HTML | CPU per sanitize call and a config to keep current |
| Trusted Types enforcement | Plain-string assignment into DOM sinks | Refactoring every sink behind a policy |
| CSP with nonces or hashes | Inline and injected script execution | Per-request nonce handling and report noise |
| `SameSite=Lax` or `Strict` | Cross-site cookie attachment | Breaks cross-site embeds and redirect flows |
| CSRF token or `Origin` check | Cross-site state-changing requests | Extra server check on every write |
| `HttpOnly` and `Secure` cookies | Script reading the cookie; plaintext transport | Needs a CSRF story because JS cannot read the token |
| `__Host-` cookie prefix | Cookie injection from a sibling subdomain | Must be `Secure`, `Path=/`, and domainless |
| OAuth 2.0 with PKCE | Authorization-code interception on public clients | Two redirects and a verifier to store |
| Short access-token lifetime | Prolonged use of a stolen token | Refresh traffic and a single-flight refresh path |
| SRI on third-party assets | Tampered CDN or vendor bundle | Breaks silently when a vendor changes bytes |
| `Permissions-Policy` | Device APIs without user intent | Small; rarely the real control |

| Browser-side controls do not do by themselves | Use instead |
| --- | --- |
| Enforce authorization | Server-side checks on every request, close to the data |
| Validate business input | Server validation and database constraints |
| Protect a user whose browser is already compromised | Shorter sessions, step-up auth, and server-side anomaly detection |
| Stop a malicious extension | Nothing in the page can; limit the data the page exposes |
| Keep a secret out of the bundle | Keep it on the server; everything shipped is public |
| Replace HTTPS | TLS everywhere, HSTS, and no mixed content |
| Stop phishing or credential stuffing | MFA, passkeys, and rate limits at the edge and in the API |
| Make a vulnerable dependency safe | Patching, pinning, and removing it |
| Limit the damage of a stolen token | Revocation, rotation with reuse detection, and audit logs |
| Compensate for an old client without `SameSite` | `Origin` checks that do not depend on cookie behavior |

> [!INFO]
> `HttpOnly` and CSRF protection are complements, not alternatives. `HttpOnly` stops a script from *reading* the session cookie; it does nothing about the browser *attaching* it to a request initiated by another origin. Any cookie-authenticated endpoint that changes state needs `SameSite`, an `Origin` check, or a token — ideally two of the three.

## How it works

### XSS is an encoding-context bug

XSS is an **encoding-context** bug. The payload is not "a script tag"; it is data that lands in a position the parser treats as code. Five contexts matter, and each has its own escape:

| Context | Example | Correct handling |
| --- | --- | --- |
| HTML text | A name printed between paragraph tags | HTML-escape `&`, `<`, `>` |
| HTML attribute | A value inside a quoted attribute | Attribute-escape, always quote |
| URL | A user link in an `href` | Validate the scheme; reject `javascript:` and `data:` |
| JavaScript | A value interpolated into a script | Serialize as JSON, never concatenate |
| CSS | A user value inside a style rule | Do not accept arbitrary CSS from users |

The classic taxonomy still describes where the payload comes from:

- **Stored XSS** — the payload is saved and served to other users.
- **Reflected XSS** — the payload comes from the request and is rendered immediately.
- **DOM XSS** — client code writes untrusted data into `innerHTML`, `eval`, or a URL.

Defenses: output encoding, framework escaping, sanitizing rich HTML with a maintained library, avoiding `dangerouslySetInnerHTML`, and CSP as defense in depth.

React escapes text children and attribute values, which removes most of the first two categories by default. The remaining paths are explicit: `dangerouslySetInnerHTML`, `href` values the app builds from user input, `element.innerHTML` in a third-party widget, `eval` and `new Function`, and template strings handed to a library that writes to the DOM. That list is short on purpose — it is the audit list.

Two modern wrinkles matter in review. First, the parser you sanitize with is not the parser the browser uses on re-serialization, so content round-tripped through a sanitizer can be re-parsed into something the sanitizer never saw (mutation XSS); that is why a maintained sanitizer beats a hand-written regex. Second, a URL in an attribute position is executable if its scheme is `javascript:`, so every user-supplied URL belongs behind a helper that validates protocol and origin.

```mermaid title="Frontend attack surface"
flowchart TD
  User[User input] --> Render[HTML rendering]
  Render -->|unsafe| XSS[Script injection]
  ThirdParty[Third-party scripts] --> DOM[DOM and cookies]
  DOM --> Exfil[Data exfiltration]
  CrossSite[Other origins] -->|forms and requests| CSRF[CSRF]
  Render --> CSP[CSP and Trusted Types]
  Cookies[Cookies] --> Flags[HttpOnly and SameSite]
  CSP --> Mitigate[Mitigations]
  Flags --> Mitigate
```

```mermaid title="Stored XSS in the support console and where each control cuts it"
sequenceDiagram
  participant M as Merchant account
  participant A as Orders API
  participant D as Order store
  participant C as Agent console
  participant X as Collector host
  M->>A: Submit fulfilment note with markup
  A->>D: Store without sanitizing
  C->>A: GET order detail
  A-->>C: Note as an HTML string
  C->>C: Render through dangerouslySetInnerHTML
  C->>C: Inline handler runs and reads the access token
  C->>X: Exfiltrate token
  Note over C: Nonce based CSP blocks the inline handler
  Note over A: Sanitizing on write removes the payload before storage
  Note over M,X: Short token lifetime and rotation bound the damage
```

## Sanitizing rich HTML

Three options, in order of preference: render as text when the product can live with it, sanitize on write when it cannot, and sanitize on read as the last line of defense.

```tsx tab="React" group="rich-text" groupTitle="Rendering merchant supplied HTML in React and Next.js"
import DOMPurify from "dompurify";

// Sanitize at the sink as well as at the API. The allow list is explicit:
// a permissive default profile silently accepts tags nobody audited.
export function renderRichText(html: string) {
  return {
    __html: DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ["style", "form", "input", "iframe"],
      FORBID_ATTR: ["srcset"],
    }),
  };
}

export function OrderNote({ note }: { note: string }) {
  return <div dangerouslySetInnerHTML={renderRichText(note)} />;
}
```

```tsx tab="Next.js" group="rich-text"
// app/orders/[id]/page.tsx — a Server Component, so the sanitizer never ships
// to the browser. DOMPurify needs a DOM implementation on the server, which is
// why the server adapter is used instead of the browser build.
import DOMPurify from "isomorphic-dompurify";

export default async function OrderPage({ params }: { params: { id: string } }) {
  const order = await getOrder(params.id);
  const clean = DOMPurify.sanitize(order.fulfillmentNote, {
    USE_PROFILES: { html: true },
  });

  return (
    <article>
      <h1>Order {order.id}</h1>
      <div dangerouslySetInnerHTML={{ __html: clean }} />
    </article>
  );
}
```

```tsx tab="Plain text" group="rich-text"
// The cheapest correct renderer: no HTML parser, no sanitizer, no bypass.
// pre-wrap preserves the line breaks the agent actually wanted.
export function OrderNote({ note }: { note: string }) {
  return <p style={{ whiteSpace: "pre-wrap" }}>{note}</p>;
}
```

> [!WARNING]
> Sanitizing on read does not undo storage. The payload is still in the database and will be re-rendered by the next consumer that forgets a sanitizer — a mobile app, a CSV export, an internal tool. Sanitize on write as well, and treat any stored HTML column as untrusted forever.

For code paths outside React, Trusted Types is the structural fix. With `require-trusted-types-for 'script'` in the policy, assigning a plain string to `innerHTML` throws, and every write must go through a named policy:

```ts title="Trusted Types policy for a non-React widget"
if (window.trustedTypes?.createPolicy) {
  const policy = window.trustedTypes.createPolicy("shop-widget", {
    createHTML: (input: string) =>
      DOMPurify.sanitize(input, { USE_PROFILES: { html: true } }),
  });

  // Only the policy may produce markup; the sanitizer call is auditable in one place.
  container.innerHTML = policy.createHTML(untrusted);
}
```

## CSRF

Cross-site request forgery tricks a logged-in browser into sending a state-changing request. Defenses:

- `SameSite=Lax` or `Strict` cookies.
- A CSRF token for cookie-based sessions.
- Checking `Origin`/`Referer` on state-changing requests.
- Avoiding state changes on `GET`.

If you use bearer tokens in an `Authorization` header, a cross-site form cannot set that header, which reduces CSRF risk but introduces token-storage risk.

The mechanism to be precise about: the browser decides whether to attach cookies from the **request target's** site, not from who initiated the request. `SameSite=Lax` allows the cookie on top-level navigations with safe methods and blocks it on a cross-site `POST`; `SameSite=Strict` also blocks cross-site navigation, which breaks links from email and chat; `SameSite=None` requires `Secure` and reopens the attack. "Same-site" is broader than "same-origin": `admin.shop.example.com` and `www.shop.example.com` share a site, so a compromised marketing subdomain can still reach the console's cookies. That is why the `__Host-` prefix and an `Origin` check both earn their place — the cookie prefix stops a sibling subdomain from *setting* the cookie, and the header check stops a sibling subdomain from *using* it.

```mermaid title="A cross-site form post against a cookie session"
sequenceDiagram
  participant V as Victim browser
  participant E as Hostile site
  participant S as shop.example API
  V->>E: Open a page with a hidden auto-submitting form
  E-->>V: Form posts to shop.example
  V->>S: POST with cookies attached by the browser
  Note over V,S: SameSite Lax omits the cookie on a cross-site POST
  S-->>V: 401 because no session arrived
  Note over S: Origin check and CSRF token reject a forged request even with a cookie
```

```ts tab="Express" group="csrf" groupTitle="CSRF defense for a cookie session and for a header token"
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

// Double submit: the cookie is readable by the app's own JavaScript on purpose,
// the header must echo it, and the Origin must match. Two independent checks,
// because a cookie set on a sibling subdomain can overwrite the first one.
export function issueCsrfCookie(response: Response) {
  const token = randomBytes(32).toString("base64url");
  response.cookie("csrf", token, {
    httpOnly: false,
    secure: true,
    sameSite: "lax",
    path: "/",
  });
  return token;
}

export function checkCsrf(request: Request, response: Response, next: NextFunction) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return next();

  const cookie = request.cookies?.csrf ?? "";
  const header = request.get("x-csrf-token") ?? "";
  const sameLength = cookie.length > 0 && cookie.length === header.length;
  const tokensMatch =
    sameLength && timingSafeEqual(Buffer.from(cookie), Buffer.from(header));
  const originOk = request.get("origin") === process.env.PUBLIC_ORIGIN;

  if (!tokensMatch || !originOk) {
    return response.status(403).json({ error: "csrf_failed" });
  }

  return next();
}
```

```ts tab="Next.js" group="csrf"
// app/api/account/email/route.ts
// A Route Handler cannot rely on SameSite alone: the check is explicit,
// fails closed when the headers are missing, and runs before any side effect.
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");

  if (origin !== process.env.PUBLIC_ORIGIN || site === "cross-site") {
    return Response.json({ error: "csrf_failed" }, { status: 403 });
  }

  const form = await request.formData();
  const email = String(form.get("email") ?? "");

  // Validate again on the server; the browser is not a validator.
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return Response.json({ error: "invalid_email" }, { status: 422 });
  }

  await updateAccountEmail(email);
  return Response.json({ ok: true });
}
```

## Token storage and auth flows

| Storage | XSS risk | CSRF risk | Notes |
| --- | --- | --- | --- |
| `HttpOnly` cookie | Cannot be read by JS | Needs CSRF defense | Preferred for session cookies |
| `localStorage` | Readable by any script | Low for header tokens | Avoid for long-lived tokens |
| Memory | Lost on refresh | Low | Good for short-lived access tokens |
| `sessionStorage` | Readable by scripts | Low | Tab-scoped |

For SPAs, the common pattern is a short-lived access token in memory plus a refresh token in an `HttpOnly`, `Secure`, `SameSite` cookie. Use OAuth 2.0 authorization code flow with **PKCE** for public clients; never ship a client secret in browser code.

```http title="Secure session cookie"
Set-Cookie: __Host-session=...; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=3600
```

The `__Host-` prefix is a browser-enforced promise: the cookie is `Secure`, has `Path=/`, and carries no `Domain`, so a sibling subdomain cannot set it. It is the cheapest defense against cookie injection and it is invisible in client code, which is exactly why it gets forgotten.

JWT handling: validate expiry, never trust a token's claims without server verification, and do not store secrets in the payload. Prefer opaque session ids when you control both ends. Three operational details decide whether a stolen token is a nuisance or an outage:

- **Refresh rotation with reuse detection.** Each refresh invalidates the previous refresh token; a second use of a rotated token means theft, so revoke the whole family.
- **Single-flight refresh in the client.** Ten parallel requests that all see a `401` must trigger one refresh, not ten; the rest queue behind it. Without this, rotation looks like token reuse and logs the user out on every cold start.
- **A backend-for-frontend when tokens are unavoidable.** The BFF keeps tokens server-side and gives the browser only an `HttpOnly` session cookie, so XSS cannot read a bearer token at all — at the cost of one more hop and a server-side session store.

## CSP and security headers

```http title="Security headers"
Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-abc123'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https://api.example.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(), geolocation=()
Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
```

CSP is the strongest XSS mitigation, but a policy with `'unsafe-inline'` is weak. Use nonces or hashes for inline scripts, and roll out with `Content-Security-Policy-Report-Only` first.

- `X-Frame-Options` or `frame-ancestors` prevents clickjacking.
- SRI (`integrity` on `<script>` and `<link>`) protects against a compromised CDN.
- Sandbox untrusted iframes with the `sandbox` attribute.
- Serve everything over HTTPS; mixed content is blocked.

> [!INFO]
> When a policy contains a nonce or a hash, browsers **ignore** `'unsafe-inline'` for `script-src`. That is why the usual migration is `'unsafe-inline'` plus a nonce in Report-Only, then remove `'unsafe-inline'` and enforce. `style-src-attr 'unsafe-inline'` is a narrower escape hatch that keeps inline style attributes working while inline scripts stay blocked.

A nonce must be unpredictable per response and present on every legitimate inline script, so something has to generate it per request. That is the real cost: a nonce policy usually makes the HTML uncacheable at the CDN.

```ts tab="Next.js" group="csp" groupTitle="A nonce based policy on a Next.js server and on a static host"
// middleware.ts — one nonce per request, shared by the HTML and the header.
import { NextResponse, type NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "style-src 'self'",
    "img-src 'self' data: https:",
    "connect-src 'self' https://api.shop.example.com",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "report-uri /api/csp-report",
  ].join("; ");

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);

  // The layout reads the nonce back with headers() and puts it on the scripts it renders.
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("content-security-policy", csp);
  return response;
}

export const config = {
  matcher: "/((?!_next/static|_next/image|favicon.ico).*)",
};
```

```nginx tab="Static host" group="csp"
# A static export cannot mint a nonce per request, so it uses hashes instead:
# the build emits the sha256 of every inline script it generated.
add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'sha256-BASE64_OF_BUILD_SCRIPT'; style-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; require-trusted-types-for 'script'" always;

add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
```

Roll out in three steps: Report-Only with a report endpoint for two weeks, then enforce the directives that already have zero violations, then add `require-trusted-types-for` and strict `frame-ancestors`. Keep the report endpoint rate limited and sampled, because a broken policy on a high-traffic page generates far more reports than the API generates requests.

## Supply chain and third parties

- Run dependency audits and pin versions.
- Review third-party scripts; each one can read the DOM and exfiltrate data.
- Load analytics and chat widgets asynchronously and with the narrowest permissions.
- Do not put secrets in frontend environment variables; anything shipped to the browser is public.
- Set session timeouts and re-authenticate for sensitive actions.

The sharper version of the same list: a third-party script in your page has the same privileges as your code. It can read form fields before submission, call your API with the user's cookies, and load more scripts. So the review question is not "is this vendor trustworthy" but "what can this script reach". A payment provider's iframe with `sandbox` and a narrow `allow` list is a different risk class from an analytics snippet with full DOM access.

On dependencies: install from the lockfile in CI (`npm ci`, or `pnpm install --frozen-lockfile`) so the build uses exactly the audited graph, keep integrity hashes, and consider `--ignore-scripts` for dependencies that should not run install hooks. Enable provenance or a signed SBOM where the registry supports it, and treat a new transitive dependency as a decision that needs an owner.

## Production notes

- **CSP rollout is a project, not a header.** Report-Only first, fix violations from real traffic, enforce per directive, keep the report endpoint behind a rate limit.
- **Nonce versus cacheability.** A per-response nonce means HTML cannot be shared between users at the CDN. Prefer hashes for static pages and nonces for server-rendered authenticated pages.
- **HSTS is close to irreversible.** Start with a short `max-age`, add `includeSubDomains` only when every subdomain is HTTPS, and enable `preload` only after that has been true for months.
- **Cookie scope.** `__Host-` prefix, `Secure`, `HttpOnly`, `SameSite=Lax`, explicit `Path`. A cookie scoped to the parent domain is a token any subdomain can read or overwrite.
- **Session lifetime.** Short access tokens, an idle timeout, an absolute timeout, and step-up re-authentication for payout, email, and password changes.
- **Revocation.** A logout that actually invalidates the refresh token, plus a server-side per-user kill switch, is what lets you respond to the next incident without waiting for expiry.
- **Same-origin isolation.** `Cross-Origin-Opener-Policy` and `Cross-Origin-Resource-Policy` limit cross-window references and cross-origin reads; cheap, and easy to forget.
- **Audit logging.** Privileged actions — payout changes, email changes, role grants — need an append-only log with actor, origin, and IP, or the next investigation starts with nothing.

## Bottlenecks

- **CSP report volume.** A malformed policy or a popular browser extension can produce millions of reports; the reporting endpoint becomes the bottleneck and must be sampled and rate limited.
- **Uncacheable HTML.** A nonce per response pushes every HTML request to the origin, multiplying render, TLS, and database load at the edge.
- **Sanitizer CPU.** Sanitizing a 1 MB rich-text document on every read at high traffic is measurable; sanitize on write and cache the cleaned value.
- **Refresh endpoint hot path.** Rotation with reuse detection writes on every refresh, and ten parallel client refreshes turn a refresh into a burst.
- **Token verification.** Verifying JWTs against a JWKS fetched per request adds a network hop to every API call; cache the keys and refresh on an unknown key id.
- **Third-party script weight.** A vendor bundle that blocks the main thread shows up as INP, not as a security metric, even when the security review is why it was allowed.
- **Redirect chains.** Several OAuth redirects before an authenticated paint are a visible latency cost on every cold session.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| HttpOnly cookies | XSS-resistant session | CSRF defense required |
| Memory tokens | Not readable after refresh | Re-login or refresh flow |
| Strict CSP | Strong XSS mitigation | Broken inline scripts and tooling |
| Third-party widgets | Fast feature delivery | Large attack surface |
| Short sessions | Limits damage | More login friction |
| Nonce policy | Blocks injected inline scripts | HTML cannot be cached per response |
| Hash policy | Cacheable and strict | Build must know every inline script |
| BFF with server-held tokens | XSS cannot read a bearer token | Extra hop and a session store |
| Sanitize on write | Clean data for every consumer | Irreversible if the allow list was wrong |
| Sanitize on read | Works with existing dirty data | Cost per render and one missed sink |
| Trusted Types | Removes a whole sink class | Refactor plus a policy layer |

## Common mistakes

- Using `dangerouslySetInnerHTML` with unsanitized input.
- Storing long-lived tokens in `localStorage`.
- Relying on CORS as authorization.
- Shipping a client secret in a SPA.
- Adding `'unsafe-inline'` to CSP and calling it done.
- Believing `HttpOnly` is CSRF protection.
- Treating "same site" as "same origin" and forgetting a shared parent domain.
- Validating a URL's text but not its scheme, so `javascript:` becomes a link target.
- Setting the CSRF cookie on the parent domain, where a sibling subdomain can overwrite it.
- Refreshing tokens in parallel per request and tripping your own reuse detection.
- Emitting a CSP nonce into the header but missing the inline script the framework injects.
- Auditing production dependencies while ignoring the install scripts they run.

## Metrics to watch

- CSP violation rate per directive per 10,000 page views, and the share of pages with enforced rather than report-only policies.
- Sanitizer rejections and sanitized payload volume, split by input surface.
- CSRF rejection rate, and `Origin`-less writes from your own clients, which should be zero.
- Authentication failure rate, refresh success rate, and refresh-token reuse detections.
- Privileged-action rate per session — payout, email, and role changes — with a per-user p99 as the anomaly signal.
- Cookie attributes observed at the edge: share of session cookies that are `Secure`, `HttpOnly`, and `SameSite`.
- SRI failures and third-party script load errors after a vendor release.
- Dependency vulnerabilities by severity and age, plus the count of dependencies with install scripts.
- Login funnel drop-off and p75 INP on the login route, because security changes are UX changes.

## Key takeaways

- Encode output and sanitize rich HTML; CSP is defense in depth.
- CSRF is about cookies and state-changing requests; use `SameSite` plus tokens.
- Keep access tokens short-lived and refresh tokens in `HttpOnly` cookies.
- Third-party scripts and dependencies are part of your attack surface.
- `HttpOnly` protects against reading, never against sending; that is what `SameSite`, `Origin`, and tokens are for.
- A nonce policy trades CDN cacheability for strictness; choose nonce or hash per page type.
- Everything in this lesson is a browser-side mitigation; authorization and validation stay on the server.

## Next

Read [Accessibility and internationalization](/topics/accessibility-and-i18n) to make the secure UI usable by everyone.
