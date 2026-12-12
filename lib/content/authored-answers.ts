import type { StudyPrompt } from "./types";

/**
 * Exact, authored answers for study-sheet prompts, keyed by topic slug then
 * prompt id (see `promptsFor` in scripts/build-content.mjs).
 *
 * - Question/challenge topics use ids: prompt, short, deep, production, followups.
 * - The `prompt` id is already answered from the outline MCQ and is omitted here.
 */
type PromptAnswers = Record<string, string>;

const ANSWERS: Record<string, PromptAnswers> = {
  "what-is-an-api": {
    short:
      "An API is a documented contract — inputs, outputs, errors, and behavior — that lets one system request data or actions from another without knowing its internals.",
    deep:
      "An API exposes resources over a transport (HTTP/REST, gRPC, GraphQL) with stable request and response schemas. The server maps each request to a handler that validates input, authorizes the caller, and returns a consistent envelope; versioning and pagination keep the contract backward-compatible. The trade-off is that every public field and behavior becomes a maintenance promise.",
    production:
      "Renaming a response field (for example `id` to `userId`) without versioning crashes downstream clients. Add fields instead of renaming, version breaking endpoints, and run contract tests against real payloads.",
    followups:
      "How do you version an API? REST vs GraphQL vs gRPC? How do you document and test the contract?",
  },
  "what-is-authentication-and-authorization": {
    short:
      "Authentication proves who the caller is; authorization decides what that authenticated caller may do.",
    deep:
      "Authentication verifies credentials (password hash, token signature, OAuth exchange) and mints an identity. Authorization then checks that identity against roles, scopes, or ownership on every protected action. They are separate layers — authn answers “who”, authz answers “what” — and both must be enforced server-side; client checks are only UX.",
    production:
      "A common bug is checking a role in the UI but not in the API, so editing the request performs forbidden actions. Enforce authorization in middleware or guards close to the data.",
    followups:
      "Sessions vs JWT for authentication? RBAC vs ABAC? Where should authorization live — guard or service?",
  },
  "what-is-jwt-and-how-does-it-work": {
    short:
      "A JWT is a signed, URL-safe token with a header, a payload of claims, and a signature that the server verifies to trust the claims without a session lookup.",
    deep:
      "The header names the algorithm, the payload carries claims (sub, exp, roles), and the signature is HMAC or RSA/ECDSA over the first two parts. It is signed, not encrypted, so anyone can read the claims; the server only checks integrity and expiry. Stateless verification is fast and scales horizontally, but revocation is hard.",
    production:
      "Decoding a JWT with `jwt.decode` instead of verifying with `jwt.verify` accepts forged `admin: true` tokens. Always verify the signature, reject the `none` algorithm, and check `exp`.",
    followups:
      "How do you revoke a JWT? Cookie vs localStorage storage? HS256 vs RS256?",
  },
  "what-is-the-difference-between-access-token-and-refresh-token": {
    short:
      "Access tokens are short-lived credentials sent with each request; refresh tokens are long-lived and used only to obtain new access tokens without re-login.",
    deep:
      "The access token (often a JWT) authorizes API calls and expires in minutes to limit the blast radius. The refresh token is stored securely, usually in an HttpOnly cookie, and exchanged at a token endpoint for a new access token; it can be rotated and revoked server-side. The trade-off is a second secret to store, rotate, and protect against theft.",
    production:
      "Refresh tokens that are not rotated or bound to a device grant long-term access if stolen. Rotate on each use, detect reuse, and store them in HttpOnly, Secure cookies.",
    followups:
      "How do you rotate refresh tokens? What happens on logout? Where should each token be stored?",
  },
  "how-does-password-hashing-work-with-bcrypt": {
    short:
      "bcrypt salts each password and applies a deliberately slow, configurable hashing cost, so brute-force attempts are expensive; you verify with its compare function, never decrypt.",
    deep:
      "bcrypt generates a random per-password salt and runs key derivation with a cost factor, embedding the salt and parameters in the output string. Verification re-hashes the input with the stored salt and compares in constant time. Higher cost slows attackers but also increases CPU per login.",
    production:
      "A low cost factor or a shared salt makes hashes cheap to crack. Use a cost that takes roughly 100–300ms on production hardware and rehash on login when you raise it.",
    followups:
      "Why not SHA-256 for passwords? bcrypt vs argon2? How do you upgrade the cost factor over time?",
  },
  "what-is-the-difference-between-hashing-and-encryption": {
    short:
      "Hashing is one-way and cannot be reversed; encryption is reversible with the right key.",
    deep:
      "Hashes are deterministic fingerprints used for integrity and password storage; encryption transforms data so it can be decrypted later for confidentiality. Hashing provides no confidentiality and encryption provides no collision resistance. Choose by intent: store passwords with a salted hash, protect recoverable data with encryption.",
    production:
      "Encrypting passwords or hashing data you must read back both fail — decrypting passwords is a breach and hashed data cannot be recovered. Match the technique to the requirement.",
    followups: "What is a salt? Symmetric vs asymmetric encryption? Where do you store the key?",
  },
  "how-do-you-implement-role-based-access-control-rbac": {
    short:
      "RBAC assigns permissions to roles and roles to users, so each action is checked against the user's role permissions instead of per-user rules.",
    deep:
      "Model permissions (read:invoice), group them into roles (editor), assign roles to users, and check the required permission on each action. This keeps authorization declarative and auditable. The trade-off is role explosion as rules grow, and coarse roles that cannot express per-resource ownership, so combine RBAC with ownership checks.",
    production:
      "Hard-coding `if (user.role === 'admin')` across handlers drifts from policy and misses new endpoints. Keep a central role-to-permission map and enforce it in one guard.",
    followups:
      "RBAC vs ABAC vs ReBAC? How do you handle temporary access? How do you test authorization rules?",
  },
  "how-do-you-protect-private-api-routes": {
    short:
      "Require a verified credential on every private route — authenticate the request in middleware, attach the user, and reject with 401 before the handler runs.",
    deep:
      "A middleware verifies the session or JWT signature and expiry, loads the identity, and short-circuits with 401 when missing or invalid. Authorization then checks ownership or role before the handler touches data. Never rely on the client hiding a route; the server must reject unauthenticated calls itself.",
    production:
      "A route registered before the auth middleware is effectively public. Order matters: mount auth globally before protected routers, and add a test that hits each private route without a token.",
    followups:
      "Where do you validate the token? How do you handle public vs private routers? How do you test auth on routes?",
  },
  "what-are-cookies-and-sessions": {
    short:
      "A cookie is a small key-value the browser sends automatically; a session is server-side state keyed by a session id stored in such a cookie.",
    deep:
      "On login the server creates a session record and sets a cookie holding an opaque session id. Each request sends the cookie, the server looks up the session, and state (user, roles) lives on the server. This makes revocation trivial but requires shared session storage across instances. Mark cookies HttpOnly, Secure, and SameSite.",
    production:
      "In-memory sessions break behind a load balancer because the next request hits a different instance. Store sessions in Redis and set the cookie flags, or the session id leaks to XSS.",
    followups: "Session vs JWT trade-offs? How do you scale sessions? What are the cookie flags?",
  },
  "how-does-logout-work-with-jwt": {
    short:
      "Because a JWT is stateless, logout removes the token from the client and, for real revocation, adds it to a server-side denylist or rotates the refresh token.",
    deep:
      "Deleting the token client-side only stops well-behaved clients; a copied token stays valid until `exp`. Real logout means short-lived access tokens plus a denylist (by `jti`) or a rotating refresh token whose stored value is invalidated, so the next refresh fails. Keep access tokens short to bound the exposure window.",
    production:
      "Without server-side revocation, a stolen access token keeps working after logout. Store a `jti`/denylist with TTL equal to token lifetime and invalidate the refresh token on logout.",
    followups: "Where do you store the denylist? How long? How does logout interact with refresh tokens?",
  },
  "how-do-you-implement-forgot-password-functionality": {
    short:
      "Send a single-use, time-limited reset token by email; the user submits it with a new password, and you verify, consume it, and rehash the password.",
    deep:
      "On request, generate a cryptographically random token, store only its hash with an expiry and user id, and email a link containing the token. On submit, look up the hash, check expiry and single use, then set a new bcrypt hash and invalidate the token. Always respond the same whether or not the email exists to avoid account enumeration.",
    production:
      "Storing the raw token or letting it live forever lets a leaked email reset any account. Store a hash, expire quickly, consume on use, and rate-limit requests.",
    followups: "How do you prevent enumeration? How long should the token live? How do you rate-limit reset requests?",
  },
  "what-are-common-security-threats-in-backend-applications": {
    short:
      "The recurring threats are injection (SQL/command), broken auth and access control, XSS/CSRF, insecure secrets, SSRF, and unvalidated input.",
    deep:
      "Injection happens when untrusted input reaches an interpreter; broken access control when checks live in the wrong place or not at all. XSS and CSRF target the browser's trust, insecure configuration leaks secrets, and SSRF lets a server reach internal networks. Defenses overlap: validate input, parameterize queries, enforce authz server-side, and harden headers.",
    production:
      "Building a query with string concatenation from `req.query` allows SQL injection. Use parameterized queries, a schema validator at the boundary, and an error handler that never echoes stack traces.",
    followups: "How do you prioritize fixes? Defense in depth? How do you test for these threats?",
  },
  "what-is-sql-injection-and-how-can-we-prevent-it": {
    short:
      "SQL injection is when untrusted input is concatenated into a query and changes its structure; prevent it by using parameterized queries and never building SQL from input.",
    deep:
      "An attacker supplies input like `' OR 1=1 --` that closes the string and alters the parsed statement. Parameterization sends the query and values separately so data cannot become syntax; ORMs and query builders do this for you. Validation and least-privilege database accounts add defense in depth but do not replace parameterization.",
    production:
      "`SELECT * FROM users WHERE email = '${email}'` is injectable. Switch to placeholders (`WHERE email = $1`) and grant the app only the privileges it needs.",
    followups: "How do ORMs prevent it? Stored procedures? What about dynamic column names?",
  },
  "what-is-xss-cross-site-scripting-and-how-to-prevent-it": {
    short:
      "XSS injects attacker script into pages other users view; prevent it by escaping output, using framework auto-escaping, and a strict Content-Security-Policy.",
    deep:
      "Stored XSS persists in the database, reflected XSS comes from the request, and DOM XSS happens client-side. The root cause is rendering untrusted data as HTML or JS. Escape on output, avoid `dangerouslySetInnerHTML`, sanitize rich text with a strict allowlist, and add CSP as a backstop. HttpOnly cookies stop script from stealing the session id.",
    production:
      "Echoing a `?q=` parameter straight into HTML lets a crafted link run script. Escape through the template engine and set `Content-Security-Policy` that blocks inline script.",
    followups: "Stored vs reflected vs DOM XSS? How does CSP help? When is sanitization needed vs escaping?",
  },
  "what-is-csrf-cross-site-request-forgery": {
    short:
      "CSRF tricks a logged-in browser into sending an authenticated request to your site; prevent it with SameSite cookies plus CSRF tokens on state-changing requests.",
    deep:
      "The browser automatically attaches cookies, so a malicious page can submit a hidden form to your endpoint and act as the user. Defenses: `SameSite=Lax/Strict` cookies, a per-session CSRF token checked on POST/PUT/DELETE, and rejecting cross-origin state changes. Bearer tokens in headers are not auto-sent, which is why token auth is naturally CSRF-resistant.",
    production:
      "A cookie-authenticated bank endpoint without a CSRF token lets a hidden form transfer funds. Set SameSite and verify a token that the attacker's page cannot read.",
    followups: "Why doesn't JWT in a header need CSRF protection? SameSite caveats? Double-submit vs synchronizer token?",
  },
  "how-do-you-secure-a-rest-api": {
    short:
      "Authenticate every call, authorize per action, validate input, use TLS, limit rates, and return errors that leak nothing.",
    deep:
      "Layer defenses: HTTPS everywhere, authenticated tokens or sessions with short lifetimes, server-side authorization, schema validation on all input, parameterized data access, rate limiting, and security headers. Log without secrets and return generic errors. Security is a set of overlapping controls, not a single switch.",
    production:
      "An API that trusts a client-supplied `userId` body field lets users act as others. Derive identity from the verified token, not the payload, and authorize on the resource.",
    followups: "How do you rate-limit? API keys vs OAuth? How do you handle secrets and headers?",
  },
  "what-is-helmet-js-and-how-does-it-help": {
    short:
      "Helmet is Express middleware that sets security-related HTTP headers such as CSP, HSTS, and X-Content-Type-Options to reduce common browser attacks.",
    deep:
      "Helmet sets headers that tell the browser to enforce protections: `Content-Security-Policy` limits script sources, `Strict-Transport-Security` forces HTTPS, `X-Frame-Options` blocks framing for clickjacking, and `X-Content-Type-Options: nosniff` stops MIME sniffing. It is a cheap hardening layer, not a substitute for input handling and authorization.",
    production:
      "Without HSTS and nosniff, a browser may downgrade to HTTP or execute a mislabeled resource. Enable Helmet early and tune CSP so it does not break legitimate assets.",
    followups: "What does CSP actually block? Does Helmet cover CSRF? What headers matter most?",
  },
  "how-do-you-safely-store-passwords": {
    short:
      "Store only a salted, slow hash (bcrypt, scrypt, or argon2) with a strong cost factor; never store plaintext or reversible encryption, and verify with the hash function's compare.",
    deep:
      "A slow, salted KDF makes offline guessing expensive and ensures identical passwords hash differently. bcrypt/argon2 embed the salt and parameters in the output, so verification re-hashes the input and compares in constant time. Never log passwords, cap input length, and rehash on login when you raise the cost.",
    production:
      "Storing MD5 or plaintext means one database leak exposes every password. Use bcrypt/argon2, enforce a cost that takes ~100–300ms, and rotate the algorithm forward over time.",
    followups: "bcrypt vs argon2? How do you migrate old hashes? How do salts prevent rainbow tables?",
  },
  "what-is-rate-limiting-and-why-is-it-used": {
    short:
      "Rate limiting caps how many requests a client may make in a time window to prevent abuse, protect resources, and keep the service fair.",
    deep:
      "Common algorithms are fixed window, sliding window, token bucket, and leaky bucket. Limits are keyed by IP, API key, or user and enforced with a shared counter such as Redis so every instance agrees. It defends against brute force, scraping, and accidental floods. The trade-off is that strict limits can block legitimate bursts, so tune per endpoint.",
    production:
      "A login endpoint without a limit lets an attacker try millions of passwords. Apply a stricter limit on auth routes, return 429 with Retry-After, and key by account as well as IP.",
    followups: "Token bucket vs sliding window? Where do you store counters? Per-user vs per-IP limits?",
  },
  "how-do-you-validate-and-sanitize-user-input": {
    short:
      "Validate every input against a strict schema at the boundary, reject what fails, and sanitize only where output context requires it.",
    deep:
      "Declare a schema (type, length, format, allowed values) and validate params, query, and body before handlers run. Rejecting invalid input is safer than trying to clean it. Sanitization is context-specific — HTML-escape for pages, parameterize for SQL — so pick the correct transformation at the sink rather than a single global filter.",
    production:
      "Trusting `req.body.count` as a number lets `\"10\"` or `{}` break logic or reach the database. Validate with a schema, coerce types, and reject extras.",
    followups: "Validation vs sanitization? Where should schemas live? How do you shape validation errors?",
  },
  "what-are-best-practices-for-securing-environment-variables": {
    short:
      "Keep secrets out of source control, inject them at runtime, validate them on startup, and give each environment its own values.",
    deep:
      "Store secrets in a manager or the platform's secret store, load them via the environment, and validate required keys at boot so misconfiguration fails fast. Never commit `.env`, log secret values, or bake them into client bundles. Rotate regularly and scope each credential to the least privilege it needs.",
    production:
      "A committed `.env` reaches git history and every clone. Add it to `.gitignore`, use a secret manager in production, and rotate anything that leaked.",
    followups: "How do you validate env config at startup? How do you rotate secrets? What about client-exposed vars?",
  },
  "what-is-mongodb-and-how-is-it-different-from-sql": {
    short:
      "MongoDB is a document database that stores JSON-like documents with flexible schemas, while SQL databases store rows in fixed-schema tables with joins and transactions as the norm.",
    deep:
      "MongoDB stores BSON documents in collections and favors embedding related data to read a whole object in one query; it scales horizontally with sharding. SQL enforces a schema and relational integrity with joins and multi-row ACID transactions. The trade-off is flexible, denormalized documents versus strong constraints and normalized queries.",
    production:
      "Treating MongoDB like SQL with many references and client-side joins causes N+1 reads and slow pages. Model around access patterns and embed data read together.",
    followups: "When do you choose document vs relational? How do you enforce schema in MongoDB? How does sharding work?",
  },
  "what-are-collections-and-documents": {
    short:
      "A document is a JSON-like record of fields; a collection is a group of related documents, roughly the table/row analogy for MongoDB.",
    deep:
      "Documents are BSON objects with a unique `_id`, nested objects, and arrays, so one document can hold a whole aggregate. A collection groups documents but does not enforce a rigid schema, so field shape can vary. The trade-off is flexibility versus the need for application-level validation or Mongoose schemas.",
    production:
      "Writing inconsistent field names (`price` vs `cost`) across documents breaks queries and indexes. Enforce a schema with Mongoose or JSON Schema validation.",
    followups: "How do you validate document shape? What is the `_id`? Collections vs capped collections?",
  },
  "what-is-mongoose-and-why-do-we-use-it": {
    short:
      "Mongoose is an ODM for MongoDB that adds schemas, validation, typed models, and helpers on top of the raw driver.",
    deep:
      "You define a schema that types fields, applies defaults and validators, and generates a model with query helpers, middleware hooks, and population. It brings structure and runtime validation that MongoDB lacks. The trade-off is some overhead and abstraction leakage for advanced queries, plus always returning hydrated documents unless you call `.lean()`.",
    production:
      "Calling `.lean()` for read-only endpoints avoids hydrating documents and roughly halves memory and time for large result sets. Use it unless you need model methods.",
    followups: "What does `.lean()` change? How do middleware hooks work? Mongoose vs the native driver?",
  },
  "what-is-the-difference-between-find-findone-and-findbyid": {
    short:
      "`find` returns a cursor of all matches, `findOne` returns the first match, and `findById` is `findOne({ _id })` by primary key.",
    deep:
      "`find` streams a cursor so you can filter, sort, and paginate; `findOne` adds a limit of one and returns a single document or null; `findById` is a shortcut that casts the id string to ObjectId and queries by `_id`. Choosing the wrong one either returns arrays when you expect one object or scans more than needed.",
    production:
      "Using `find({ _id })` and indexing `[0]` on a unique key wastes a cursor; use `findById`. Missing `await` returns a Query object that serializes incorrectly.",
    followups: "What does a cursor do? Why does `_id` need explicit casting? How do you paginate with `find`?",
  },
  "what-is-populate-and-how-does-it-work": {
    short:
      "`populate` replaces a stored reference id with the referenced document, running an extra query (or `$lookup`) to resolve it.",
    deep:
      "A document stores an ObjectId reference; `populate` fetches the referenced collection and swaps the id for the document at query time. It is Mongoose convenience over separate queries, so it can cause N+1 if used in loops. Like a join, it trades a read-time cost for normalized storage.",
    production:
      "Populating inside a loop over 1000 docs issues 1000 extra queries. Populate at the top level, batch ids, or use an aggregation `$lookup` to resolve in one round trip.",
    followups: "How do you avoid N+1 with populate? populate vs `$lookup`? What about virtual populate?",
  },
  "what-is-the-aggregation-pipeline": {
    short:
      "The aggregation pipeline transforms documents through ordered stages like `$match`, `$group`, `$lookup`, and `$project` to compute results server-side.",
    deep:
      "Each stage passes documents to the next: `$match` filters, `$group` aggregates, `$lookup` joins, `$sort`/`$limit` order and trim, and `$project` shapes output. Later stages see only what earlier stages produce, so pushing `$match` and `$sort` before `$group` lets indexes and memory work in your favor. It moves computation into the database instead of the app.",
    production:
      "A `$group` before `$match` processes the whole collection and can exceed the 100MB memory limit. Filter first, use `allowDiskUse` only as a fallback, and index the fields you match and sort.",
    followups: "What does `$facet` do? How does stage order affect performance? When does it spill to disk?",
  },
  "what-are-indexes-in-mongodb": {
    short:
      "Indexes are B-tree structures on one or more fields that let MongoDB find documents without scanning the whole collection.",
    deep:
      "A default `_id` index exists; you add compound and multikey indexes to support common filters and sorts. The query planner uses an index to avoid a collection scan, and `explain()` shows whether it did. Indexes cost write time and storage, so add them for frequent queries rather than everywhere.",
    production:
      "An unindexed `find({ email })` scans every document and slows as data grows. Add an index on `email`, verify with `explain('executionStats')` that `totalDocsExamined` is small.",
    followups: "Compound index field order? Why does an index slow writes? What is a covered query?",
  },
  "what-is-the-difference-between-embedding-and-referencing": {
    short:
      "Embedding stores related data inside the parent document for one-query reads; referencing stores ids and joins later to avoid duplication.",
    deep:
      "Embed when the child is small, bounded, and always read with the parent (an order's line items). Reference when data is large, shared, unbounded, or updated independently (a user with millions of posts). Embedding avoids joins but can hit the 16MB document limit and duplicate data; referencing normalizes but needs extra reads.",
    production:
      "Embedding an ever-growing array (comments) eventually hits the 16MB limit and rewrites the whole document on every update. Reference unbounded collections.",
    followups: "What is the 16MB limit? How does embedding affect updates? When is a hybrid best?",
  },
  "what-are-lookup-and-unwind": {
    short:
      "`$lookup` joins documents from another collection; `$unwind` flattens an array into one document per element.",
    deep:
      "`$lookup` performs a left-outer join in the aggregation pipeline, adding a matching-documents array to each input document. `$unwind` then deconstructs that array so each element becomes its own document, which is usually needed before `$group`. `preserveNullAndEmptyArrays` keeps parents with no matches.",
    production:
      "`$lookup` without index support on the foreign field scans the joined collection for every input document. Index the local and foreign fields and filter before the join.",
    followups: "How do you keep documents with no matches? `$lookup` performance? `$unwind` with `includeArrayIndex`?",
  },
  "what-are-transactions-in-mongodb": {
    short:
      "MongoDB multi-document transactions let several writes across documents or collections commit atomically or roll back together, within a replica set or sharded cluster.",
    deep:
      "You start a session, call `startTransaction`, run operations with the session, then `commitTransaction`; any error triggers `abortTransaction` and no write persists. This gives multi-document ACID at the cost of holding locks and slower throughput, and transactions have a time limit. Single-document writes are already atomic, so use transactions only when several documents must change together.",
    production:
      "Doing slow work (HTTP calls, heavy compute) inside a transaction holds locks and can exceed the transaction timeout. Keep transactions short and do external work outside them.",
    followups: "When do you actually need a transaction? How long can they run? How do retries work?",
  },
  "what-is-express-js-and-why-do-we-use-it": {
    short:
      "Express is a minimal Node.js web framework that gives you routing, middleware, and request/response helpers over the built-in HTTP server.",
    deep:
      "Express wraps Node's `http` module with a routing table and an ordered middleware chain, so a request flows through functions that can read the request, add data, or end the response. It stays unopinionated, which means speed of setup but also that you choose validation, auth, and error handling. Most of its behavior is middleware composition.",
    production:
      "Without an error handler or a body parser, malformed JSON or thrown errors hang requests. Register `express.json()`, a 404 handler, and a four-argument error handler at the end of the stack.",
    followups: "How does the middleware chain work? Express vs Fastify vs NestJS? How do you handle async errors?",
  },
  "what-is-middleware": {
    short:
      "Middleware is a function that receives `(req, res, next)` and runs in order to inspect, modify, or short-circuit a request before the final handler.",
    deep:
      "Each middleware can read or change the request and response, call `next()` to pass control, or end the response. Order defines behavior: logging, parsing, auth, and validation run top to bottom. Error middleware has four arguments and only runs when `next(err)` is called.",
    production:
      "A middleware that neither responds nor calls `next()` silently hangs the request. Always call `next()` or send a response on every path.",
    followups: "How does middleware order matter? How do async errors reach the error handler? Why four arguments for error middleware?",
  },
  "what-are-the-different-types-of-middleware": {
    short:
      "Express middleware types are application, router, error-handling, built-in, and third-party middleware.",
    deep:
      "Application-level middleware is bound with `app.use`, router-level with `router.use`, error-handling uses four arguments, built-ins include `express.json` and `express.static`, and third-party packages such as `cors` or `helmet` plug into the same chain. They differ mainly by where they attach and how they match routes.",
    production:
      "Mounting CORS or auth only on some routers leaks inconsistent behavior. Attach global concerns at the app level and route-specific ones on the router.",
    followups: "Router vs app middleware? When does error middleware run? How does `express.Router` scope middleware?",
  },
  "what-is-the-difference-between-app-use-and-app-get": {
    short:
      "`app.use` matches any HTTP method and path prefix and runs for every request; `app.get` handles only GET requests on an exact route pattern.",
    deep:
      "`app.use('/api', mw)` mounts middleware for all methods under `/api`, including subpaths, and is how you compose middleware. `app.get('/api/users/:id', handler)` matches only GET and only that pattern. Using `app.get` for middleware misses other methods; using `app.use` when you meant one method leaks behavior.",
    production:
      "Registering `app.use('/users', handler)` for a route accidentally runs it for POST and DELETE too. Use method-specific handlers for endpoints and `app.use` for cross-cutting middleware.",
    followups: "What is path-prefix matching? How does `next('route')` behave? How do routers differ from `app.use`?",
  },
  "what-are-req-params-req-query-and-req-body": {
    short:
      "`req.params` holds path parameters, `req.query` holds the query string, and `req.body` holds the parsed request payload.",
    deep:
      "`req.params.id` comes from the route pattern `/users/:id`, `req.query` is parsed from `?page=2`, and `req.body` requires a parser like `express.json()`. Params and query are always strings, so cast and validate them; body shape depends on content type. Validate all three against a schema before use.",
    production:
      "Using `req.query.limit` directly in a database call without casting or validating allows `\"100000\"` or injection-shaped input. Coerce and validate with a schema.",
    followups: "Why are params and query strings strings? When is `req.body` undefined? How do you validate each?",
  },
  "how-do-you-handle-errors-in-express-js": {
    short:
      "Forward errors with `next(err)` to a four-argument error middleware that maps them to a status code and a safe response body.",
    deep:
      "Synchronous throws are caught by Express, but async errors in older versions must be wrapped or passed to `next`. A centralized error handler inspects the error type, logs the details, and returns a generic message without a stack trace. This keeps handlers focused and responses consistent.",
    production:
      "An unhandled async rejection in a route either crashes the process or hangs the request. Wrap handlers in an async wrapper that calls `next(err)` and always end with an error middleware.",
    followups: "How do async errors reach the handler? What should the error response contain? How do you avoid leaking stack traces?",
  },
  "what-is-the-purpose-of-next": {
    short:
      "`next()` passes control to the next middleware or route handler; `next(err)` skips ahead to the error handler.",
    deep:
      "Express is an ordered chain, so `next()` is how one middleware hands the request onward. If you neither respond nor call `next`, the request stalls. `next('route')` skips the remaining handlers of the current route, and `next(err)` jumps to error middleware.",
    production:
      "A validation middleware that returns without calling `next()` on success, or calls it twice, stalls or double-processes the request. Call `next()` exactly once.",
    followups: "What does `next('route')` do? What happens if you call `next()` twice? How does `next(err)` differ?",
  },
  "how-do-you-structure-a-large-express-js-project": {
    short:
      "Split by feature or layer — routes, controllers, services, and models — keep configuration and middleware centralized, and mount routers per resource.",
    deep:
      "Routes declare endpoints and wire middleware, controllers handle HTTP concerns, services hold business logic and are independently testable, and models/data access are separated. Centralize server setup, config, and error handling; mount each feature router under a versioned prefix. This keeps concerns isolated as the app grows.",
    production:
      "Mixing database calls and business logic inside route files makes testing and reuse painful. Move logic into services so routes stay thin and unit-testable.",
    followups: "Feature-based vs layer-based structure? Where does validation live? How do you share middleware?",
  },
  "what-is-rest-api-architecture": {
    short:
      "REST is an architectural style where clients manipulate resources identified by URLs using uniform HTTP methods and stateless requests.",
    deep:
      "Resources are nouns (`/users/42`), actions are HTTP verbs (GET, POST, PUT, PATCH, DELETE), and responses use status codes plus representations like JSON. Each request is self-contained (stateless), so any server can handle it, and responses should be cacheable where safe. The trade-off is many round trips and over/under-fetching compared with GraphQL.",
    production:
      "Encoding actions in URLs (`/getUser`, `/deleteUser`) breaks the uniform interface and caching. Use nouns and verbs, return correct status codes, and paginate collections.",
    followups: "PUT vs PATCH? How do you version a REST API? What makes a request cacheable?",
  },
  "how-do-you-implement-api-validation": {
    short:
      "Validate params, query, and body against a schema before the handler runs, reject invalid input with 400, and coerce/trim as the schema allows.",
    deep:
      "A shared schema (for example Zod, Joi, or express-validator) declares types, ranges, and formats, and you apply it in middleware so handlers receive trusted data. Validation errors are mapped to a consistent 400 shape. This catches bad input early and keeps each handler simple.",
    production:
      "Trusting a numeric `limit` from the query string can pass a string to the database. Coerce and validate, cap ranges, and return a structured error listing the invalid fields.",
    followups: "Where should schemas live? How do you shape validation errors? Validation vs sanitization?",
  },
  "what-is-node-js-and-how-does-it-work-internally": {
    short:
      "Node.js is a JavaScript runtime built on V8 that runs JS on a single thread and delegates I/O to libuv and the OS, exposing async APIs and an event loop.",
    deep:
      "V8 compiles and runs JavaScript; Node adds C++ bindings and libuv, which provides the event loop, thread pool, and async I/O. Timers, I/O callbacks, and microtasks are queued and drained in phases, so slow synchronous code blocks everything. The trade-off is excellent I/O concurrency with poor fit for CPU-bound work.",
    production:
      "A large synchronous loop or `fs.readFileSync` in a request handler blocks the event loop for every client. Offload CPU work to worker threads or a separate service and use async APIs.",
    followups: "What does libuv do? What is the thread pool used for? Why is blocking the event loop bad?",
  },
  "is-node-js-single-threaded": {
    short:
      "Your JavaScript runs on one thread, but Node is not single-threaded: libuv uses a thread pool for file and DNS work and the OS handles network I/O.",
    deep:
      "There is a single main thread executing JS and the event loop, which avoids shared-memory races. Behind it, libuv maintains a small thread pool for blocking operations and the kernel does asynchronous networking. To use more cores you run worker threads or a cluster of processes. This is why CPU-heavy JS still stalls requests.",
    production:
      "Assuming Node can parallelize CPU work across cores leads to overloaded single-process APIs. Use `worker_threads` or cluster/fork per core for CPU or scale horizontally.",
    followups: "What does libuv's thread pool do? When do you need worker threads? How does clustering use cores?",
  },
  "what-is-the-event-loop": {
    short:
      "The event loop is the mechanism that repeatedly drains queued callbacks — timers, I/O, and microtasks — so a single thread can handle many concurrent operations without blocking.",
    deep:
      "It processes phases in order: timers, pending callbacks, poll (I/O), check (`setImmediate`), then close callbacks, draining microtasks (`process.nextTick`, promises) between each. Callbacks run only when the stack is empty, so long synchronous work delays everything queued behind it. This is what enables non-blocking concurrency.",
    production:
      "A tight synchronous computation inside a handler starves timers and I/O, so other requests time out. Break work into chunks, use `setImmediate`, or move it off-thread.",
    followups: "What are the event loop phases? Where do promises run? Why does `setImmediate` differ from `setTimeout(0)`?",
  },
  "what-is-blocking-vs-non-blocking-i-o": {
    short:
      "Blocking I/O waits for the operation to finish before continuing; non-blocking I/O starts it and continues, handling the result later via a callback, promise, or stream.",
    deep:
      "Node's async APIs hand work to libuv and the kernel, freeing the event loop to serve other requests meanwhile. Synchronous variants (`readFileSync`, CPU loops) occupy the single thread, so every pending request waits. Async is not free — it adds scheduling and needs error handling — but it is what gives Node its concurrency.",
    production:
      "Using `readFileSync` or a heavy `JSON.parse` on a big payload in a hot path blocks the loop. Switch to async I/O and offload large parsing.",
    followups: "Does `await` make CPU work non-blocking? What uses the libuv thread pool? What happens when the pool is saturated?",
  },
  "what-is-the-difference-between-process-nexttick-setimmediate-and-settimeout": {
    short:
      "`process.nextTick` runs after the current operation before any phase, `setImmediate` runs in the check phase after I/O, and `setTimeout` runs in the timers phase after at least the given delay.",
    deep:
      "The microtask queues (`nextTick` then promise jobs) drain between every phase, so `nextTick` always runs before `setImmediate` and timers. `setImmediate` is checked after the poll phase, which makes it reliable after I/O. `setTimeout(fn, 0)` is clamped to about 1ms and can run before or after `setImmediate` on the first tick.",
    production:
      "Recursively calling `process.nextTick` starves timers and I/O because microtasks drain first. Use `setImmediate` to yield to the loop instead.",
    followups: "Which runs first: `nextTick` or a resolved promise? Why is `setTimeout(0)` clamped? When is `setImmediate` better?",
  },
  "what-are-streams-and-buffers": {
    short:
      "A buffer is raw binary memory for fixed-size chunks; a stream processes data incrementally in chunks instead of loading it all at once.",
    deep:
      "Buffers hold bytes; streams (readable, writable, duplex, transform) move chunks with backpressure so a slow consumer slows the producer. This keeps memory flat for large files or network data. `pipeline` wires streams and propagates errors and cleanup, unlike raw `pipe`.",
    production:
      "Reading a multi-GB file with `readFile` loads it all into memory and can OOM. Stream it with `createReadStream` and `pipeline` to keep memory bounded.",
    followups: "What is backpressure? Why prefer `pipeline` over `pipe`? Buffers vs streams — when to choose each?",
  },
  "what-is-eventemitter": {
    short:
      "`EventEmitter` is Node's observer primitive: objects emit named events and registered listeners are called synchronously when the event fires.",
    deep:
      "You `emit('event', payload)` and every listener for that name runs in order on the same thread; `once` removes a listener after one call. It is the base of many Node APIs (streams, servers). Because listeners run synchronously, a slow or throwing listener blocks the emitter and can crash the process.",
    production:
      "Adding listeners per request to a long-lived emitter leaks memory and triggers the max-listeners warning. Remove listeners or create the emitter per request scope.",
    followups: "Are listeners sync or async? What is the max-listeners warning? How do you handle listener errors?",
  },
  "what-are-worker-threads": {
    short:
      "Worker threads run JavaScript on additional OS threads with their own event loop, so CPU-bound work can run without blocking the main thread.",
    deep:
      "You spawn a `Worker` with a script or `eval`, pass data via `postMessage`/`MessageChannel`, and share memory with `SharedArrayBuffer`. Unlike child processes they share the same process and some memory but not JS objects, so communication is structured-clone messaging. This is the tool for CPU-heavy tasks, at the cost of message-passing overhead.",
    production:
      "Spawning a worker per request exhausts threads and memory. Use a fixed pool of workers and queue tasks, and only offload genuinely CPU-bound work.",
    followups: "Worker threads vs cluster? How do you share memory? When is a worker overkill?",
  },
  "what-is-clustering-in-node-js": {
    short:
      "Clustering forks multiple Node processes that share the same port, so the app uses every CPU core while each process keeps its own single-threaded event loop.",
    deep:
      "The cluster module lets a primary process fork workers; the OS or primary distributes incoming connections across them. Because processes do not share memory, state must live in an external store like Redis, and sticky sessions may be needed. It scales CPU and improves resilience, but each worker is still single-threaded.",
    production:
      "In-memory sessions or caches break across cluster workers because a request may hit a different process. Store shared state in Redis and health-check/restart crashed workers.",
    followups: "Cluster vs worker threads? How is load balanced? Why do sessions break across workers?",
  },
  "how-does-node-js-handle-multiple-requests-simultaneously": {
    short:
      "It runs one event loop that starts each request's async work and moves on, resuming with callbacks when I/O completes — concurrency without parallel JS execution.",
    deep:
      "Incoming connections are accepted and handled by callbacks; DB and network calls are delegated to libuv/kernel, freeing the loop to accept more requests. When a result is ready, its callback is queued and run. So many requests are in flight while only one JS callback executes at a time; CPU-bound handlers serialize.",
    production:
      "One expensive synchronous handler serializes every other request behind it, causing timeouts under load. Keep handlers non-blocking and offload CPU work to workers.",
    followups: "What happens if one handler blocks? How does this compare with thread-per-request servers? How do you scale across cores?",
  },
  "what-is-the-difference-between-var-let-and-const": {
    short:
      "`var` is function-scoped and hoisted as `undefined`; `let` and `const` are block-scoped, and `const` also forbids reassignment.",
    deep:
      "`var` leaks out of blocks and can be redeclared, which causes subtle bugs. `let` is block-scoped and hoisted but in the temporal dead zone until initialized; `const` is the same but cannot be rebound (the object it points to can still mutate). Prefer `const` by default and `let` when reassigning; avoid `var`.",
    production:
      "Using `var` in a loop with closures captures the final index, giving unexpected values in callbacks. Use `let` so each iteration gets its own binding.",
    followups: "What is the temporal dead zone? Is `const` object truly immutable? How does block scoping affect closures?",
  },
  "what-is-hoisting-and-temporal-dead-zone": {
    short:
      "Hoisting moves declarations to the top of their scope; the temporal dead zone is the span where a `let`/`const` exists but cannot be accessed before initialization.",
    deep:
      "Function declarations are fully hoisted and callable early; `var` is hoisted but initialized to `undefined`; `let`/`const` are hoisted without initialization, so accessing them before their declaration throws a `ReferenceError` — that window is the TDZ. This makes initialization order explicit and catches use-before-define bugs.",
    production:
      "Referencing a `const` from an earlier function call throws a TDZ `ReferenceError`, not `undefined`. Declare values before use, and keep initialization near declaration.",
    followups: "Are function declarations hoisted? Why does `var` give `undefined`? How does TDZ differ per scope?",
  },
  "what-are-closures-and-lexical-scope": {
    short:
      "Lexical scope is where variables are defined; a closure is a function that keeps access to its outer scope's variables even after that scope returns.",
    deep:
      "A function captures the environment where it was created, not where it is called, so it can read and write outer variables later. Closures power callbacks, module patterns, and private state. They also retain referenced variables in memory, which can leak if a long-lived closure holds large data.",
    production:
      "A closure inside a loop over `var` captures the shared binding, so all handlers see the last value. Use `let` or pass the value in to capture per-iteration state.",
    followups: "Why can closures cause memory leaks? How do you create private state? Closure vs `this`?",
  },
  "what-are-promises-and-how-do-they-work": {
    short:
      "A promise is an object representing a future value that is pending, fulfilled, or rejected, with `then`/`catch` handlers scheduled as microtasks.",
    deep:
      "`resolve`/`reject` settle the promise once; `then` returns a new promise so chains flatten, and `catch` handles rejection. Handlers run as microtasks after the current stack, so they never interleave with synchronous code. `Promise.all` fails fast, `allSettled` waits for all, and `race`/`any` settle on the first result.",
    production:
      "Forgetting to return a promise in a chain breaks sequencing, and an unhandled rejection can crash newer Node processes. Always return or await promises and attach a `catch`.",
    followups: "`Promise.all` vs `allSettled`? What is an unhandled rejection? How do microtasks order relative to timers?",
  },
  "what-is-async-await-and-how-do-you-handle-errors": {
    short:
      "`async`/`await` lets you write promise-based code in a synchronous style; a rejected promise surfaces as a thrown error, caught with `try/catch`.",
    deep:
      "An `async` function always returns a promise; `await` pauses the function (not the thread) until the promise settles, resuming as a microtask. Errors from awaited promises become exceptions, so `try/catch` works, and uncaught ones become unhandled rejections. Sequential awaits serialize work, so parallelize independent calls with `Promise.all`.",
    production:
      "Awaiting inside a `forEach` does not wait, so the function returns before work completes. Use `for...of` for sequence or `Promise.all(map)` for concurrency, wrapped in `try/catch`.",
    followups: "Does `await` block the thread? How do you run calls in parallel? How do you handle errors across many promises?",
  },
  "what-is-the-event-loop-call-stack-and-microtask-queue": {
    short:
      "The call stack runs synchronous code, the microtask queue holds promise/`nextTick` callbacks, and the event loop moves callbacks from queues to the stack when it empties.",
    deep:
      "Synchronous calls push onto the stack until it empties; then all microtasks drain (including chained promises) before the next task such as a timer or I/O callback. This ordering means a resolved promise runs before a `setTimeout(…, 0)` and a `process.nextTick` runs before promise jobs. Understanding it explains async output order.",
    production:
      "A microtask that schedules another microtask can starve timers and I/O indefinitely. Avoid unbounded promise chains in a single tick; yield with `setImmediate` when needed.",
    followups: "Microtasks vs macrotasks? What runs first: `nextTick`, promise, or timeout? How does this affect rendering?",
  },
  "what-is-the-this-keyword-and-how-does-binding-work": {
    short:
      "`this` is determined by how a function is called: the object before a dot, the global/undefined for plain calls, the new instance for constructors, or an explicit bind/call/apply.",
    deep:
      "Regular functions get `this` at call time (receiver), while arrow functions capture `this` lexically from the enclosing scope. `bind` creates a permanently bound function; `call`/`apply` invoke with a chosen receiver. Losing the receiver (for example passing a method as a callback) is the classic source of `this` bugs.",
    production:
      "Passing `obj.method` as a callback detaches it from `obj`, so `this` becomes `undefined`. Wrap it (`() => obj.method()`), use `bind`, or define the method as an arrow.",
    followups: "Arrow vs regular function `this`? `call` vs `apply` vs `bind`? What is `this` in a class method?",
  },
  "what-are-map-filter-reduce-and-other-array-methods": {
    short:
      "`map` transforms each element, `filter` keeps matching ones, and `reduce` folds the array into a single value; they return new arrays or values without mutating the source.",
    deep:
      "`map` returns a new array of equal length, `filter` a shorter one, and `reduce` accumulates using an initial value, which also risks the common bug of omitting the initial value. `find`/`some`/`every` short-circuit, and `forEach` is for side effects only. These are declarative and chainable versus manual loops.",
    production:
      "Calling `async` callbacks inside `map` returns an array of promises you must `Promise.all`; inside `forEach` nothing is awaited. Use `map` + `Promise.all` for concurrent async work.",
    followups: "`reduce` with vs without initial value? `map` vs `forEach`? Which methods mutate the array?",
  },
  "what-is-the-difference-between-shallow-copy-and-deep-copy": {
    short:
      "A shallow copy duplicates only the top level and shares nested references; a deep copy recursively duplicates nested objects so nothing is shared.",
    deep:
      "`{...obj}` and `Object.assign` copy references to nested objects, so mutating a nested field affects both copies. A deep copy (via `structuredClone`, a library, or careful recursion) creates independent nested data. Deep copy is safer but slower and must handle cycles, functions, and special types.",
    production:
      "A shallow copy of a config object then mutating `copy.options.timeout` also changes the original, causing cross-request bugs. Use `structuredClone` or define immutability for nested state.",
    followups: "What does `structuredClone` not handle? How does immutable state avoid copies? When is shallow enough?",
  },
  "what-are-commonjs-and-es-modules": {
    short:
      "CommonJS uses `require`/`module.exports` with synchronous runtime loading; ES Modules use `import`/`export` with static, hoisted bindings.",
    deep:
      "ESM is the standardized, statically analyzable format enabling tree-shaking and top-level `await`, with live bindings and deferred evaluation. CommonJS is Node's original system: `require` loads synchronously and exports are copied values. Node supports ESM via `.mjs` or `\"type\": \"module\"`, and the two interoperate with caveats around default exports and timing.",
    production:
      "Mixing `require` and `import` in a project with both module systems causes `ERR_REQUIRE_ESM` or `undefined` default imports. Pick one module type per package and configure `type` and file extensions deliberately.",
    followups: "Can you `require` an ESM module? What is tree-shaking? How do the two interoperate in Node?",
  },
  "state-management-migration": {
    short:
      "`useContext` re-renders every consumer when any part of the context value changes, so split contexts and memoize, or migrate to Redux Toolkit selectors that subscribe components to only the slices they read.",
    deep:
      "A Context provider broadcasts one value; changing it re-renders all consumers, and a new object identity each render makes that worse. RTK solves this with a store plus `useSelector`, which subscribes a component to a derived slice and skips re-render when that slice is unchanged (with shallow equality). Migration means moving state into slices, replacing context reads with selectors, and dispatching actions for writes.",
    production:
      "Passing an unmemoized `{ user, cart }` object into a single context re-renders the whole tree on any update. Memoize the value, split providers, and use `useSelector` per field during the migration.",
    followups: "Why does `useContext` re-render consumers? How does `useSelector` avoid re-renders? Context vs RTK vs Zustand?",
  },
  "secure-react-routing": {
    short:
      "Navigate with `navigate('/history', { state: { accountId } })` and read it from `useLocation().state` so the id never appears in the URL, history, or logs.",
    deep:
      "Router state is kept in the history entry's in-memory state, not the query string, so it is not shareable, bookmarkable, or sent to the server via the address bar. Treat it as trusted only for UX: the destination page must still authorize the `accountId` server-side, because a user can construct routes. For deep links or refreshes, re-fetch the id from an authenticated API instead of relying on state.",
    production:
      "Putting `?accountId=123` in the URL leaks the id into logs, referrers, and screenshots, and lets users edit it. Use `state`, and re-validate ownership on the server on hard refresh when state is lost.",
    followups: "What happens to `location.state` on refresh? Is router state secure? How do you protect the route itself?",
  },
  "vite-build-security": {
    short:
      "Set `build.sourcemap: false` (and keep `server.sourcemap` or the default dev behavior) so production bundles omit maps while dev keeps them.",
    deep:
      "`build.sourcemap` controls emitted `.map` files for the production build; dev serves inline maps regardless. So `build: { sourcemap: false }` disables them only for `vite build` while `vite dev` still maps stack traces. Verify no `.map` files ship, and also disable `build.minify` source-map hints and hidden maps.",
    production:
      "Shipping `.map` files exposes original source to anyone who opens devtools. Set `build.sourcemap` to `false` (or upload maps privately to your error tracker) and confirm the dist folder has no `.map` files.",
    followups: "How do you keep private source maps for error reporting? Does dev still map errors? What about library builds?",
  },
  "api-payload-fallbacks": {
    short:
      "Normalize the response at the boundary — validate the schema and map fields with fallbacks/defaults — before it reaches components, so missing or renamed properties never render as `undefined` crashes.",
    deep:
      "Instead of trusting `transaction.transactionDate`, run the payload through a schema (Zod + a mapper) that accepts `createdAt` as a fallback and outputs a stable shape. Components read normalized fields or a safe accessor with defaults. A failed parse renders an error/empty state rather than throwing during render. This keeps UI resilient to backend drift.",
    production:
      "`new Date(transaction.transactionDate).toISOString()` throws a `RangeError` when the field is missing or renamed. Normalize with `transactionDate ?? createdAt`, validate the schema, and guard formatting.",
    followups: "Where do you normalize data? Schema validation vs defensive accessors? How do you show partial failures?",
  },
  "otp-screen-implementation": {
    short:
      "Use an array of controlled inputs with refs: focus the next on input, move back and clear on Backspace when empty, distribute a pasted string across boxes, and drive a resend timer with `setInterval` in an effect.",
    deep:
      "Each box holds one digit; on change you write the digit, validate it, and focus `refs[i+1].current`. Backspace on an empty box focuses and clears the previous one. A paste handler slices the clipboard string across boxes and focuses the first empty or the last. The countdown uses `useState` plus an effect interval cleared on unmount, disabling Resend until zero. On complete, join the digits and submit once.",
    production:
      "Not clearing the interval on unmount leaks timers, and not guarding submit causes duplicate verification calls after the code completes. Clear the interval in cleanup and submit once when all boxes fill.",
    followups: "How do you handle backspace shifting? How do you support paste? How do you avoid duplicate submits?",
  },
  "session-persistence-and-guards": {
    short:
      "On app load, restore the session (token or cookie) before rendering protected routes, and in a route guard redirect to login when the session is absent — showing a loading state until the check finishes.",
    deep:
      "A hard refresh wipes in-memory auth state, so a guard that reads it too early bounces logged-in users. Kick off a `me`/refresh request, keep the app in a `loading` state, then render protected routes or `navigate('/login', { state: { from } })`. Store the token in an HttpOnly cookie or persistent storage so it survives reloads, and re-verify server-side on each protected request.",
    production:
      "Redirecting to login before the session check resolves causes a flash to login on every refresh. Gate the router behind an auth-loading state and only redirect after the check completes.",
    followups: "How do you avoid a login flash on refresh? Cookie vs localStorage persistence? How do you return to the intended page?",
  },
  "dynamic-ui-styling": {
    short:
      "Drive styled-components with props — pass the account status and derive cursor, opacity, and pointer-events so a DORMANT row is visibly and functionally disabled.",
    deep:
      "Define a styled row that reads a prop like `$dormant` and sets `cursor: not-allowed`, reduced opacity, and `pointer-events: none` (or guards the click handler). Because styles depend on props, the component re-styles when status changes without extra classes. Also block the action in JS, not just CSS, so keyboard and programmatic events cannot bypass it.",
    production:
      "Relying only on `pointer-events: none` leaves the row clickable via keyboard or Enter. Guard the handler with the status check and set `aria-disabled`, so the disabled state is both visual and functional.",
    followups: "Props vs transient props in styled-components? How do you block clicks accessibly? CSS vs JS enforcement?",
  },
  "dependency-management": {
    short:
      "Scan with `npm audit`/Dependabot, upgrade the vulnerable package within your constraints, and pin or override transitive versions with `overrides` (npm) or `resolutions` (yarn) when a direct dependency pulls the bad version.",
    deep:
      "Direct dependencies are easy to bump; the hard part is a transitive copy several levels deep. Use `npm ls <pkg>` to see who pulls it, then add an `overrides` entry to force a patched version, reinstall, and run the test suite to catch breakage. Lockfiles make upgrades reproducible. Do it in a branch, verify the audit is clean, and gate CI on known-vulnerability checks.",
    production:
      "Bumping lodash at the top level while a transitive dependency still pins the vulnerable version leaves the CVE open. Add an override for the deep package, confirm with `npm ls lodash`, and re-run audit.",
    followups: "How do you force a transitive version? `overrides` vs `resolutions`? How do you test a risky upgrade?",
  },
  "where": {
    short:
      "WHERE filters individual rows before grouping and aggregation; use HAVING to filter grouped results.",
    deep:
      "WHERE runs per row during the scan, so it reduces the rows that enter GROUP BY and can use indexes. HAVING runs after grouping and evaluates aggregate conditions. Filtering as early as possible in WHERE is cheaper than filtering aggregates later, and a condition on an aggregate (like COUNT(*) > 5) must go in HAVING because it does not exist yet.",
    production:
      "Writing `WHERE COUNT(*) > 5` throws or fails because aggregates are unavailable before grouping; move it to HAVING. Keep sargable, non-wrapped columns in WHERE so indexes apply.",
    followups: "WHERE vs HAVING? Does WHERE use indexes? How does WHERE interact with JOIN and NULL?",
  },
};

export function getAuthoredAnswerSet(
  topicSlug: string
): PromptAnswers | undefined {
  return ANSWERS[topicSlug];
}

export function getAuthoredAnswers(
  topicSlug: string,
  prompts: StudyPrompt[]
): Record<string, string> {
  const byId = ANSWERS[topicSlug];
  if (!byId) return {};
  const result: Record<string, string> = {};
  for (const prompt of prompts) {
    const answer = byId[prompt.id];
    if (answer) result[prompt.label] = answer;
  }
  return result;
}
