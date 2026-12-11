// Authored MCQ options for outline questions, keyed by the exact item label.
// The build rotates option order deterministically, so `correctOption: 0` is fine.
export const OUTLINE_MCQS = {
  WHERE: {
    options: [
      "WHERE filters individual rows before grouping and aggregation.",
      "WHERE filters groups after GROUP BY.",
      "WHERE sorts the result set.",
      "WHERE joins two tables together.",
    ],
    correctOption: 0,
    answer: "WHERE filters rows before GROUP BY; use HAVING to filter grouped results.",
  },
  "What is an API": {
    options: [
      "A contract that lets one software system request data or actions from another.",
      "A database engine used to store application records.",
      "A UI framework for rendering server-side pages.",
      "A network cable standard for connecting clients.",
    ],
    correctOption: 0,
    answer: "An API is a defined contract: inputs, outputs, errors, and behavior between software systems.",
  },
  "What is Authentication and Authorization?": {
    options: [
      "Authentication verifies who a user is; authorization decides what that user may do.",
      "Authentication decides permissions; authorization verifies identity.",
      "Both terms mean the same thing and are interchangeable.",
      "Authentication encrypts traffic; authorization stores passwords.",
    ],
    correctOption: 0,
    answer: "Authentication proves identity; authorization enforces permissions for an authenticated identity.",
  },
  "What is JWT and how does it work?": {
    options: [
      "A signed token carrying claims; the server verifies the signature and trusts the claims.",
      "An encrypted database row that stores the user's password.",
      "A cookie that never expires and needs no verification.",
      "A session id stored only on the client with no signature.",
    ],
    correctOption: 0,
    answer: "A JWT has header, payload, and signature sections; verification proves integrity, not secrecy.",
  },
  "What is the difference between Access Token and Refresh Token?": {
    options: [
      "Access tokens are short-lived credentials; refresh tokens obtain new access tokens without re-login.",
      "Refresh tokens are sent with every request; access tokens are only used to log out.",
      "Access tokens never expire; refresh tokens expire every minute.",
      "They are identical tokens with different names.",
    ],
    correctOption: 0,
    answer: "Keep access tokens short-lived and store refresh tokens securely so they can be rotated and revoked.",
  },
  "How does password hashing work with bcrypt?": {
    options: [
      "bcrypt salts and deliberately slows hashing so brute-force attempts are expensive.",
      "bcrypt encrypts passwords so they can be decrypted for comparison.",
      "bcrypt stores passwords in plain text with a random prefix.",
      "bcrypt is a symmetric cipher used for session cookies.",
    ],
    correctOption: 0,
    answer: "bcrypt includes a per-password salt and a configurable cost factor; compare with its verify function, never decrypt.",
  },
  "What is the difference between Hashing and Encryption?": {
    options: [
      "Hashing is one-way; encryption is reversible with a key.",
      "Hashing is reversible; encryption is one-way.",
      "Both are reversible with the same key.",
      "Both are one-way and cannot be reversed.",
    ],
    correctOption: 0,
    answer: "Use hashing for passwords and encryption when data must be recovered later.",
  },
  "How do you implement Role-Based Access Control (RBAC)?": {
    options: [
      "Assign permissions to roles, then assign roles to users.",
      "Assign permissions directly to every user and never use roles.",
      "Store permissions in the JWT and never check them again.",
      "Use the user's email domain as the only permission check.",
    ],
    correctOption: 0,
    answer: "Roles are the stable layer between users and permissions; enforce checks on the server.",
  },
  "How do you protect private API routes?": {
    options: [
      "Verify authentication, then enforce authorization before the handler runs.",
      "Hide the route from the frontend and trust that clients will not call it.",
      "Rely on CORS to block every unauthorized request.",
      "Put the secret in the client bundle and check it in the browser.",
    ],
    correctOption: 0,
    answer: "Authentication identifies the caller; authorization must run server-side before any side effect.",
  },
  "What are Cookies and Sessions?": {
    options: [
      "The server stores session state; the browser sends a session cookie to identify it.",
      "The server stores the whole session in the browser cookie unencrypted.",
      "Sessions require no server-side storage or verification.",
      "Cookies are only used for CSS preferences, never auth.",
    ],
    correctOption: 0,
    answer: "A session cookie carries an opaque id; state and expiration live on the server.",
  },
  "How does logout work with JWT?": {
    options: [
      "Short-lived access tokens expire; revoke the refresh token or keep a denylist for immediate logout.",
      "Delete the token from localStorage; the server can no longer accept it.",
      "JWT logout is impossible because tokens are stateless.",
      "Change the signing secret on every logout for every user.",
    ],
    correctOption: 0,
    answer: "Stateless access tokens remain valid until expiry, so revoke refresh tokens or denylist the token id.",
  },
  "How do you implement Forgot Password functionality?": {
    options: [
      "Send a single-use, time-limited reset token; store only its hash and invalidate it after use.",
      "Email the user's current password in plain text.",
      "Let the user reset any account by entering only an email.",
      "Store the reset token forever so the link always works.",
    ],
    correctOption: 0,
    answer: "Reset tokens must be random, hashed at rest, single-use, time-limited, and invalidated after success.",
  },
  "What are common security threats in backend applications?": {
    options: [
      "Injection, broken authentication, XSS, CSRF, misconfiguration, and sensitive-data exposure.",
      "Only slow network speeds and disk failures.",
      "Only weak CSS and missing images.",
      "Only expired TLS certificates.",
    ],
    correctOption: 0,
    answer: "Defend the OWASP-style classes: injection, auth, access control, misconfiguration, and data exposure.",
  },
  "What is SQL Injection and how can we prevent it?": {
    options: [
      "Use parameterized queries and validate input; never concatenate user input into SQL.",
      "Escape the input on the client and trust the server.",
      "Store the query in a cookie and run it later.",
      "Use string concatenation but hide the error messages.",
    ],
    correctOption: 0,
    answer: "Parameterized queries separate SQL code from data and are the primary defense.",
  },
  "What is XSS (Cross-Site Scripting) and how to prevent it?": {
    options: [
      "Escape output, use CSP, and treat user HTML as untrusted.",
      "Store all user input as HTML and render it directly.",
      "Disable JavaScript on the server.",
      "Trust any input that comes from a logged-in user.",
    ],
    correctOption: 0,
    answer: "XSS executes attacker script in another user's browser; context-aware escaping and CSP prevent it.",
  },
  "What is CSRF (Cross-Site Request Forgery)?": {
    options: [
      "Use CSRF tokens or SameSite cookies so another site cannot perform authenticated actions.",
      "Accept any request that includes a valid session cookie.",
      "Disable HTTPS so tokens cannot be intercepted.",
      "Store the CSRF token in a public URL.",
    ],
    correctOption: 0,
    answer: "CSRF abuses ambient credentials; anti-CSRF tokens and SameSite cookies stop cross-site requests.",
  },
  "How do you secure a REST API?": {
    options: [
      "Use HTTPS, authentication, authorization, validation, rate limiting, and least-privilege access.",
      "Rely on a secret API path as the only protection.",
      "Return full stack traces to help clients debug.",
      "Allow every origin and every HTTP method.",
    ],
    correctOption: 0,
    answer: "Security is layered: transport, identity, authorization, validation, limits, and safe errors.",
  },
  "What is Helmet.js and how does it help?": {
    options: [
      "Sets security-related HTTP headers such as CSP, HSTS, and frame protections.",
      "Encrypts the database at rest.",
      "Replaces authentication middleware.",
      "Compresses response bodies.",
    ],
    correctOption: 0,
    answer: "Helmet sets defensive headers; it complements, rather than replaces, application security.",
  },
  "How do you safely store passwords?": {
    options: [
      "Hash with a slow, salted algorithm such as bcrypt or Argon2.",
      "Encrypt with a hard-coded key in the repository.",
      "Store them in plain text but restrict the database user.",
      "Base64-encode them before storage.",
    ],
    correctOption: 0,
    answer: "Use a memory-hard or adaptive hash with a unique salt and compare using the library's verify function.",
  },
  "What is Rate Limiting and why is it used?": {
    options: [
      "Caps request volume per client or key to reduce abuse and brute force.",
      "Increases server CPU so every request finishes faster.",
      "Encrypts request bodies.",
      "Replaces authorization checks.",
    ],
    correctOption: 0,
    answer: "Rate limiting protects availability and slows credential stuffing, scraping, and abuse.",
  },
  "How do you validate and sanitize user input?": {
    options: [
      "Validate shape and types at the boundary; sanitize only where the output context requires it.",
      "Trust client-side validation and skip server checks.",
      "Remove every character that is not a letter.",
      "Validate only after writing to the database.",
    ],
    correctOption: 0,
    answer: "Validate against an allowlist at the boundary and escape per output context; never rely on the client.",
  },
  "What are best practices for securing environment variables?": {
    options: [
      "Keep secrets out of source control, load them at runtime, and restrict access per environment.",
      "Commit the .env file so every developer has the secrets.",
      "Put secrets in the client bundle for convenience.",
      "Log all environment variables at startup.",
    ],
    correctOption: 0,
    answer: "Secrets belong in a managed store, scoped per environment, with rotation and no client exposure.",
  },
  "What is MongoDB and how is it different from SQL?": {
    options: [
      "MongoDB stores flexible JSON-like documents; SQL stores rows in relational tables with schemas.",
      "MongoDB is a relational database; SQL stores documents.",
      "MongoDB has no indexes and cannot query fields.",
      "SQL databases cannot enforce relationships.",
    ],
    correctOption: 0,
    answer: "MongoDB is document-oriented with flexible schemas; SQL is relational with joins and strict schemas.",
  },
  "What are Collections and Documents?": {
    options: [
      "A collection groups documents; a document is a JSON-like record with fields.",
      "A document groups collections; a collection is a single field.",
      "Collections are SQL tables and documents are rows with fixed schemas.",
      "Both are aliases for database indexes.",
    ],
    correctOption: 0,
    answer: "A collection is the container; each document is an independent BSON record with its own fields.",
  },
  "What is Mongoose and why do we use it?": {
    options: [
      "An ODM that adds schemas, validation, and models on top of MongoDB.",
      "A SQL migration tool for PostgreSQL.",
      "A frontend state manager.",
      "A replacement for the MongoDB server.",
    ],
    correctOption: 0,
    answer: "Mongoose models documents, validates data, and adds query helpers while MongoDB remains the store.",
  },
  "What is the difference between find(), findOne() and findById()?": {
    options: [
      "find returns a list or cursor; findOne returns one document; findById looks up by _id.",
      "findById returns all documents; find returns one.",
      "findOne returns a count; findById returns a cursor.",
      "All three are identical aliases.",
    ],
    correctOption: 0,
    answer: "Use find for many, findOne for an arbitrary single match, and findById for the primary key.",
  },
  "What is populate() and how does it work?": {
    options: [
      "Replaces referenced ids with documents from another collection.",
      "Deletes all documents in a collection.",
      "Creates a database backup.",
      "Aggregates numeric fields.",
    ],
    correctOption: 0,
    answer: "populate resolves a reference field by running an additional query and replacing ids with documents.",
  },
  "What is the Aggregation Pipeline?": {
    options: [
      "A sequence of stages that transform and analyze documents.",
      "A list of indexes applied at startup.",
      "A transaction log.",
      "A UI for editing schemas.",
    ],
    correctOption: 0,
    answer: "Stages such as match, group, project, lookup, and unwind process documents in order.",
  },
  "What are Indexes in MongoDB?": {
    options: [
      "Data structures that speed up queries at the cost of write and storage overhead.",
      "Copies of every document stored in memory forever.",
      "Constraints that prevent all duplicate values.",
      "Backup snapshots.",
    ],
    correctOption: 0,
    answer: "Indexes make reads faster but add write cost; design them around real query patterns.",
  },
  "What is the difference between Embedding and Referencing?": {
    options: [
      "Embed data read together; reference data that is large, shared, or independently updated.",
      "Always embed everything to avoid joins.",
      "Always reference everything to avoid duplication.",
      "Embedding and referencing are identical.",
    ],
    correctOption: 0,
    answer: "Model around access patterns: embed for locality, reference for independence and shared data.",
  },
  "What are $lookup and $unwind?": {
    options: [
      "$lookup joins another collection; $unwind expands an array into one document per element.",
      "$lookup sorts documents; $unwind groups them.",
      "$lookup removes duplicates; $unwind creates indexes.",
      "Both are write operations.",
    ],
    correctOption: 0,
    answer: "$lookup performs a left-outer join; $unwind turns array elements into separate documents.",
  },
  "What are Transactions in MongoDB?": {
    options: [
      "Multi-document operations that commit or abort atomically.",
      "Single-field updates that cannot fail.",
      "A way to bypass indexes.",
      "Automatic backups.",
    ],
    correctOption: 0,
    answer: "Sessions and transactions group multiple document writes into one atomic unit.",
  },
  "What is Express.js and why do we use it?": {
    options: [
      "A minimal Node.js web framework for routing, middleware, and HTTP helpers.",
      "A database engine.",
      "A frontend rendering library.",
      "A process manager for Node.js.",
    ],
    correctOption: 0,
    answer: "Express is a thin HTTP framework: routes, middleware, request/response helpers, and error handling.",
  },
  "What is middleware?": {
    options: [
      "A function with req, res, and next that runs in order during a request.",
      "A database migration.",
      "A client-side event listener.",
      "A type of HTTP status code.",
    ],
    correctOption: 0,
    answer: "Middleware composes the request pipeline and can read, modify, respond, or call next.",
  },
  "What are the different types of middleware?": {
    options: [
      "Application, router, error-handling, built-in, and third-party middleware.",
      "Only authentication middleware.",
      "Only JSON parsers.",
      "Only error handlers.",
    ],
    correctOption: 0,
    answer: "Express middleware is scoped by registration: app-level, router-level, error, built-in, and third-party.",
  },
  "What is the difference between app.use() and app.get()?": {
    options: [
      "app.use matches path prefixes for all methods; app.get handles GET and the exact route pattern.",
      "app.use only handles GET; app.get handles all methods.",
      "app.use matches exact paths; app.get matches prefixes.",
      "They are aliases.",
    ],
    correctOption: 0,
    answer: "app.use mounts middleware for prefixes and every method; app.get registers a GET route.",
  },
  "What are req.params, req.query and req.body?": {
    options: [
      "params come from the route pattern, query from the URL string, body from the parsed request payload.",
      "params come from the body, query from headers, body from cookies.",
      "All three are always plain strings from the URL.",
      "They are interchangeable.",
    ],
    correctOption: 0,
    answer: "Params are named route segments, query is the parsed query string, and body is parser output.",
  },
  "How do you handle errors in Express.js?": {
    options: [
      "Use error-handling middleware with four arguments and call next(error).",
      "Throw inside the route and let the process crash.",
      "Send a 200 with the error message.",
      "Ignore errors after the response is sent.",
    ],
    correctOption: 0,
    answer: "Forward errors with next(error) to a four-argument error middleware that shapes the response.",
  },
  "What is the purpose of next()?": {
    options: [
      "Passes control to the next middleware or error handler.",
      "Ends the response immediately.",
      "Restarts the request.",
      "Closes the server.",
    ],
    correctOption: 0,
    answer: "next() advances the chain; next(error) skips to error middleware.",
  },
  "How do you structure a large Express.js project?": {
    options: [
      "Separate routes, controllers, services, models, middleware, and configuration.",
      "Put all handlers in one file.",
      "Use one route file per HTTP method.",
      "Store secrets in route files.",
    ],
    correctOption: 0,
    answer: "Layer by responsibility: routes → controllers → services → data access, with shared middleware and config.",
  },
  "What is REST API architecture?": {
    options: [
      "Resources identified by URLs, stateless requests, standard HTTP methods, and representations.",
      "RPC calls that ignore HTTP semantics.",
      "A database schema with no HTTP layer.",
      "A UI component tree.",
    ],
    correctOption: 0,
    answer: "REST models resources, uses HTTP semantics, stays stateless per request, and returns representations.",
  },
  "How do you implement API validation?": {
    options: [
      "Validate params, query, and body at the boundary, then pass typed data inward.",
      "Validate only in the browser.",
      "Validate after side effects begin.",
      "Trust any input that is valid JSON.",
    ],
    correctOption: 0,
    answer: "Use schemas per input source at the HTTP boundary and reject invalid requests before business logic.",
  },
  "What is Node.js and how does it work internally?": {
    options: [
      "A JavaScript runtime built on V8 with libuv providing the event loop and async I/O.",
      "A browser engine that runs JavaScript in the DOM.",
      "A database that stores JavaScript functions.",
      "A compiler that turns JavaScript into native threads.",
    ],
    correctOption: 0,
    answer: "V8 executes JavaScript; libuv supplies the event loop and async I/O; bindings connect them.",
  },
  "Is Node.js single-threaded?": {
    options: [
      "JavaScript runs on one main thread, while libuv and the OS handle async work.",
      "The whole process uses one thread for everything.",
      "Each request gets its own JavaScript thread.",
      "Node.js cannot use multiple cores.",
    ],
    correctOption: 0,
    answer: "Application JavaScript runs on one thread, but libuv's pool and OS readiness provide concurrency.",
  },
  "What is the Event Loop?": {
    options: [
      "The scheduler that runs callbacks in phases and drains microtasks between them.",
      "A timer that fires every millisecond.",
      "A thread pool for CPU work.",
      "A database transaction log.",
    ],
    correctOption: 0,
    answer: "The event loop advances through phases, draining nextTick and microtask queues between phases.",
  },
  "What is blocking vs non-blocking I/O?": {
    options: [
      "Blocking waits for I/O on the thread; non-blocking submits work and continues, with completion delivered later.",
      "Blocking is always faster in production.",
      "Non-blocking means the work runs in parallel JavaScript.",
      "Both are identical in Node.js.",
    ],
    correctOption: 0,
    answer: "Non-blocking I/O frees the thread to run other callbacks while libuv or the OS waits.",
  },
  "What is the difference between process.nextTick(), setImmediate() and setTimeout()?": {
    options: [
      "nextTick runs before microtasks; setImmediate runs in the check phase; setTimeout runs in timers when due.",
      "setTimeout always runs before nextTick.",
      "All three run in the same FIFO queue.",
      "setImmediate is a browser-only API.",
    ],
    correctOption: 0,
    answer: "nextTick drains first, then promise microtasks; setImmediate runs in check; setTimeout runs in timers.",
  },
  "What are Streams and Buffers?": {
    options: [
      "Streams process data incrementally; buffers hold finite binary data in memory.",
      "Streams load everything into memory; buffers process chunks.",
      "Buffers are only for network sockets.",
      "They are interchangeable.",
    ],
    correctOption: 0,
    answer: "Use streams for incremental data and buffers for finite binary values.",
  },
  "What is EventEmitter?": {
    options: [
      "An object that emits named events and calls registered listeners.",
      "A database trigger.",
      "An HTTP client.",
      "A process manager.",
    ],
    correctOption: 0,
    answer: "EventEmitter provides on/once/emit/removeListener semantics for event-driven modules.",
  },
  "What are Worker Threads?": {
    options: [
      "Separate JavaScript threads with their own isolates for CPU-bound work.",
      "Lightweight promises that run on the main thread.",
      "Processes that share a heap.",
      "A replacement for the event loop.",
    ],
    correctOption: 0,
    answer: "worker_threads runs JavaScript in parallel isolates and communicates through messages or shared memory.",
  },
  "What is Clustering in Node.js?": {
    options: [
      "Fork multiple processes that can share a listening port and use multiple cores.",
      "Create threads inside one process.",
      "Share memory between processes.",
      "Replace the need for a load balancer entirely.",
    ],
    correctOption: 0,
    answer: "cluster forks worker processes, typically one per core, with a shared server handle.",
  },
  "How does Node.js handle multiple requests simultaneously?": {
    options: [
      "The event loop interleaves callbacks while libuv and the OS handle I/O, so one thread serves many connections.",
      "Each request blocks until the previous one finishes.",
      "Node.js spawns a thread per request.",
      "Requests run in parallel JavaScript automatically.",
    ],
    correctOption: 0,
    answer: "Concurrency comes from non-blocking I/O and callback scheduling, not parallel JavaScript execution.",
  },
  "What is the difference between var, let and const?": {
    options: [
      "var is function-scoped and hoisted; let and const are block-scoped; const cannot be reassigned.",
      "All three are block-scoped and identical.",
      "let is function-scoped; var is block-scoped.",
      "const allows reassignment but not redeclaration.",
    ],
    correctOption: 0,
    answer: "var is function-scoped; let/const are block-scoped; const only prevents reassignment, not mutation.",
  },
  "What is hoisting and temporal dead zone?": {
    options: [
      "Declarations are hoisted; let and const stay in a temporal dead zone until initialized.",
      "let and const are never hoisted and cannot be referenced at all.",
      "Hoisting moves values, not declarations.",
      "The temporal dead zone only applies to var.",
    ],
    correctOption: 0,
    answer: "Hoisting moves declarations to the top; TDZ is the period before let/const initialization.",
  },
  "What are closures and lexical scope?": {
    options: [
      "A closure captures variables from its lexical scope even after the outer function returns.",
      "Closures copy only primitive values.",
      "Closures are created only by classes.",
      "Lexical scope is determined at call time.",
    ],
    correctOption: 0,
    answer: "Functions retain access to their lexical environment, which is how closures preserve state.",
  },
  "What are promises and how do they work?": {
    options: [
      "Objects representing eventual completion or failure, with then, catch, and finally handlers.",
      "Synchronous callbacks that run immediately.",
      "A replacement for the event loop.",
      "A database transaction.",
    ],
    correctOption: 0,
    answer: "A promise is a state machine (pending, fulfilled, rejected) whose handlers run as microtasks.",
  },
  "What is async/await and how do you handle errors?": {
    options: [
      "async functions return promises; await pauses until settlement; use try/catch for rejections.",
      "await blocks the whole process.",
      "async functions cannot throw.",
      "try/catch cannot catch rejected promises.",
    ],
    correctOption: 0,
    answer: "await is promise syntax: it suspends only the async function and rejects can be caught with try/catch.",
  },
  "What is the event loop, call stack and microtask queue?": {
    options: [
      "The stack runs synchronous code; the loop picks tasks; microtasks drain before the next task.",
      "The microtask queue runs only after timers.",
      "The call stack stores database rows.",
      "The event loop is the same as the microtask queue.",
    ],
    correctOption: 0,
    answer: "Synchronous calls use the stack, queued tasks run through the loop, and microtasks drain between tasks.",
  },
  "What is the this keyword and how does binding work?": {
    options: [
      "this depends on the call site; arrow functions capture it lexically.",
      "this always refers to the global object.",
      "this is fixed at function definition for normal functions.",
      "Arrow functions have their own this.",
    ],
    correctOption: 0,
    answer: "Normal functions bind this at call time; arrows inherit it from the enclosing lexical scope.",
  },
  "What are map, filter, reduce and other array methods?": {
    options: [
      "map transforms, filter selects, and reduce accumulates; each returns a new value.",
      "map mutates the original array; filter sorts it; reduce deletes items.",
      "All three mutate the original array.",
      "They are only available in Node.js, not browsers.",
    ],
    correctOption: 0,
    answer: "These methods are non-mutating transformations; reduce can build any accumulated result.",
  },
  "What is the difference between shallow copy and deep copy?": {
    options: [
      "A shallow copy duplicates the top level; a deep copy duplicates nested structures too.",
      "A shallow copy duplicates nested objects; a deep copy only the top level.",
      "Both are identical.",
      "Deep copy is always shallow for arrays.",
    ],
    correctOption: 0,
    answer: "Shallow copies share nested references; deep copies recursively clone reachable structures.",
  },
  "What are CommonJS and ES Modules?": {
    options: [
      "CommonJS uses require and module.exports; ES modules use import and export with static structure.",
      "CommonJS uses import and export; ES modules use require.",
      "Both are browser-only.",
      "ES modules cannot export values.",
    ],
    correctOption: 0,
    answer: "CommonJS is dynamic and synchronous; ESM is static, supports live bindings, and is analyzed before evaluation.",
  },
  "State Management Migration": {
    options: [
      "Context re-renders every consumer when the provider value changes; RTK uses selector subscriptions so only affected components update.",
      "Context re-renders only the provider, so the bottleneck is the database.",
      "RTK re-renders every component on every action, which is why it replaces Context.",
      "The Context API cannot store objects, so RTK is required for any state.",
    ],
    correctOption: 0,
    answer: "Context broadcasts provider updates; split contexts or selector-based stores (RTK) narrow re-renders.",
  },
  "Secure React Routing": {
    options: [
      "Navigate with location.state or an in-memory store so accountId is not part of the URL.",
      "Put accountId in the query string so it is easy to bookmark.",
      "Store it in localStorage and leave it there across sessions.",
      "Encode it in the page title.",
    ],
    correctOption: 0,
    answer: "Keep sensitive identifiers out of the address bar; pass them through navigation state or memory.",
  },
  "Vite Build Security": {
    options: [
      "Set build.sourcemap to false and leave server source maps enabled for local development.",
      "Set build.sourcemap to true and disable dev source maps.",
      "Disable source maps for both build and dev.",
      "Put the maps in the public directory.",
    ],
    correctOption: 0,
    answer: "Disable source maps in production build config while preserving them for the dev server.",
  },
  "API Payload Fallbacks": {
    options: [
      "Normalize or validate the response at the boundary and use safe defaults before rendering.",
      "Render directly and let React crash on undefined.",
      "Store the raw payload in global state and assume the shape.",
      "Hide the whole app when a field is missing.",
    ],
    correctOption: 0,
    answer: "Map API responses into a stable view model and fall back before the component reads fields.",
  },
  "OTP Screen Implementation": {
    options: [
      "Use an array of input refs, fill all boxes on paste, move focus on input and backspace, and track a resend timer.",
      "Use one text input and ignore paste and backspace.",
      "Store each digit in a separate component without refs or focus management.",
      "Disable resend permanently.",
    ],
    correctOption: 0,
    answer: "Refs drive focus; paste distributes digits; backspace moves backward; a timer gates resend.",
  },
  "Session Persistence & Guards": {
    options: [
      "Restore the session, then gate protected routes and redirect unauthenticated users to login.",
      "Trust the client-side route and never check the session.",
      "Redirect every hard refresh to login even when authenticated.",
      "Store the auth token in the URL.",
    ],
    correctOption: 0,
    answer: "Rehydrate auth state before rendering protected routes, then redirect when no valid session exists.",
  },
  "Dynamic UI Styling": {
    options: [
      "Pass account status into styled-components and derive disabled styles, cursor, and pointer-events from it.",
      "Inline every style string in the component body.",
      "Use a global stylesheet and never branch on status.",
      "Apply styles only after a click, regardless of status.",
    ],
    correctOption: 0,
    answer: "Drive styles from props/state so disabled rows change appearance and block interaction consistently.",
  },
  "Dependency Management": {
    options: [
      "Audit, update direct dependencies, use resolutions or overrides for vulnerable transitive versions, and test the upgrade.",
      "Delete the lockfile and install the latest versions without testing.",
      "Ignore advisories and pin the vulnerable version forever.",
      "Upgrade only dev dependencies.",
    ],
    correctOption: 0,
    answer: "Patch direct and transitive versions deliberately, lock the result, and run the test suite.",
  },
};
