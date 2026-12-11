---
title: "Frontend security: XSS, CSRF, CSP, and token handling"
summary: Browser threat models, output encoding, CSRF defenses, content security policy, secure cookies, OAuth PKCE, JWT storage, supply-chain checks, and security headers.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, security, xss, csrf, csp, oauth, jwt, cookies]
objectives:
  - Explain XSS and CSRF with a concrete attack path
  - Choose a token storage and auth flow that matches the threat model
  - Apply CSP, security headers, and cookie flags
  - Treat third-party scripts and dependencies as attack surface
---

## Overview

The browser is a hostile execution environment: it runs code from your app, your dependencies, your CDN, and third-party widgets. Frontend security is about limiting what that code can do and making sure user input never becomes executable code.

## Browser threat model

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

## XSS

Cross-site scripting happens when untrusted input is interpreted as HTML or JavaScript.

- **Stored XSS** — the payload is saved and served to other users.
- **Reflected XSS** — the payload comes from the request and is rendered immediately.
- **DOM XSS** — client code writes untrusted data into `innerHTML`, `eval`, or a URL.

Defenses: output encoding, framework escaping, sanitizing rich HTML with a maintained library, avoiding `dangerouslySetInnerHTML`, and CSP as defense in depth.

```ts title="safe-html.ts"
import DOMPurify from "dompurify";

export function renderRichText(html: string) {
  return { __html: DOMPurify.sanitize(html, { USE_PROFILES: { html: true } }) };
}
```

## CSRF

Cross-site request forgery tricks a logged-in browser into sending a state-changing request. Defenses:

- `SameSite=Lax` or `Strict` cookies.
- A CSRF token for cookie-based sessions.
- Checking `Origin`/`Referer` on state-changing requests.
- Avoiding state changes on `GET`.

If you use bearer tokens in an `Authorization` header, a cross-site form cannot set that header, which reduces CSRF risk but introduces token-storage risk.

## Token storage and auth flows

| Storage | XSS risk | CSRF risk | Notes |
| --- | --- | --- | --- |
| `HttpOnly` cookie | Cannot be read by JS | Needs CSRF defense | Preferred for session cookies |
| `localStorage` | Readable by any script | Low for header tokens | Avoid for long-lived tokens |
| Memory | Lost on refresh | Low | Good for short-lived access tokens |
| `sessionStorage` | Readable by scripts | Low | Tab-scoped |

For SPAs, the common pattern is a short-lived access token in memory plus a refresh token in an `HttpOnly`, `Secure`, `SameSite` cookie. Use OAuth 2.0 authorization code flow with **PKCE** for public clients; never ship a client secret in browser code.

```http title="Secure session cookie"
Set-Cookie: session=...; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=3600
```

JWT handling: validate expiry, never trust a token's claims without server verification, and do not store secrets in the payload. Prefer opaque session ids when you control both ends.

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

## Supply chain and third parties

- Run dependency audits and pin versions.
- Review third-party scripts; each one can read the DOM and exfiltrate data.
- Load analytics and chat widgets asynchronously and with the narrowest permissions.
- Do not put secrets in frontend environment variables; anything shipped to the browser is public.
- Set session timeouts and re-authenticate for sensitive actions.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| HttpOnly cookies | XSS-resistant session | CSRF defense required |
| Memory tokens | Not readable after refresh | Re-login or refresh flow |
| Strict CSP | Strong XSS mitigation | Broken inline scripts and tooling |
| Third-party widgets | Fast feature delivery | Large attack surface |
| Short sessions | Limits damage | More login friction |

## Common mistakes

- Using `dangerouslySetInnerHTML` with unsanitized input.
- Storing long-lived tokens in `localStorage`.
- Relying on CORS as authorization.
- Shipping a client secret in a SPA.
- Adding `'unsafe-inline'` to CSP and calling it done.

## Key takeaways

- Encode output and sanitize rich HTML; CSP is defense in depth.
- CSRF is about cookies and state-changing requests; use `SameSite` plus tokens.
- Keep access tokens short-lived and refresh tokens in `HttpOnly` cookies.
- Third-party scripts and dependencies are part of your attack surface.

## Next

Read [Accessibility and internationalization](/topics/accessibility-and-i18n) to make the secure UI usable by everyone.
