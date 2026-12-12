## When should you scale vertically instead of horizontally?

**Difficulty:** beginner
**Tags:** scaling, capacity, architecture
**Topic:** vertical-vs-horizontal-scaling

**Options**
- [x] Vertical adds capacity to one machine; horizontal adds machines and needs stateless or shardable services.
- [ ] Vertical adds more machines; horizontal adds CPU and memory to a single machine.
- [ ] Horizontal scaling never needs a load balancer or shared state.
- [ ] Vertical scaling removes the need for replication and backups.

**Short answer**
Vertical scaling makes one machine bigger; horizontal scaling adds more machines and requires the application to spread work across them safely.

**Detailed answer**
Vertical scaling is the simplest step: more CPU, memory, or faster disks on the existing host. It keeps the architecture unchanged but hits a hardware ceiling, costs rise non-linearly, and the host remains a single point of failure. Horizontal scaling adds replicas, which raises throughput and availability but moves complexity into the application: sessions must be shared or stateless, writes need a single owner or sharding, and a load balancer must distribute traffic.

**Follow-up questions**
1. Which state makes an application hard to scale horizontally?
2. What breaks first when you add replicas behind a load balancer?
3. When is a bigger machine cheaper than more machines?

**Common mistakes**
- Assuming horizontal scaling is always better, regardless of state or team size.
- Forgetting that a single database primary still caps write throughput.
- Scaling out before measuring which resource is actually saturated.

## What does a load balancer actually do with a request?

**Difficulty:** intermediate
**Tags:** load-balancing, availability, http
**Topic:** load-balancing

**Options**
- [x] It picks a healthy backend with a balancing algorithm, then forwards or proxies the request to it.
- [ ] It encrypts the request body so the backend cannot read it.
- [ ] It executes the application code before forwarding the request.
- [ ] It replaces the database by caching every response permanently.

**Short answer**
A load balancer chooses a healthy backend using a balancing algorithm and forwards traffic to it, so clients see one endpoint while many servers serve them.

**Detailed answer**
Layer 4 balancers route by IP and port and cannot inspect HTTP semantics; layer 7 balancers parse HTTP, so they can route by path or header, terminate TLS, and retry idempotent requests. Health checks remove failing backends from rotation. Algorithms trade fairness against state: round robin is simple, least connections handles uneven request cost, and consistent hashing keeps a client on the same backend when cache locality matters.

**Follow-up questions**
1. Why do sticky sessions complicate horizontal scaling?
2. What is the difference between a load balancer and a reverse proxy?
3. How does a health check interact with graceful shutdown?

**Common mistakes**
- Pointing clients directly at backends and assuming the balancer is transparent.
- Using round robin when request cost varies wildly.
- Treating a passing TCP check as proof that the application works.

## Which statement about cache-aside is correct?

**Difficulty:** intermediate
**Tags:** caching, redis, invalidation
**Topic:** caching

**Options**
- [x] The application reads the cache first, loads from the database on a miss, then populates the cache.
- [ ] The database writes to the cache and the application never reads the database.
- [ ] The cache is the source of truth and the database is optional.
- [ ] Cache-aside guarantees the cache and database never disagree.

**Short answer**
In cache-aside the application owns the cache: read the cache, fall back to the database on a miss, then write the result back into the cache with a TTL.

**Detailed answer**
Cache-aside keeps the cache optional and the database authoritative. The trade-off is coherence: a write must invalidate or update the cached value, and the window between a database write and invalidation can serve stale data. Under a hot key, many misses can hit the database at once (a stampede), so production systems add request coalescing, jittered TTLs, or a short lock. The cache does not make writes faster unless you also adopt write-through or write-behind.

**Follow-up questions**
1. How do you invalidate a cache entry safely after a write?
2. What is a cache stampede, and how do you prevent it?
3. When would write-behind caching be a bad idea?

**Common mistakes**
- Treating the cache as durable storage.
- Setting every key to the same TTL, so entries expire together.
- Invalidating before the database write commits.

## What makes a CDN effective for static assets?

**Difficulty:** beginner
**Tags:** cdn, caching, latency
**Topic:** cdn

**Options**
- [x] It serves copies from an edge location near the user and caches them by URL and response headers.
- [ ] It compresses origin database queries before they reach the user.
- [ ] It stores user sessions at the edge so any region can authenticate without a shared store.
- [ ] It removes the need for cache-control headers because edges always revalidate.

**Short answer**
A CDN puts copies of static content on edge servers near users, cutting latency and origin load while honoring cache-control to decide freshness.

**Detailed answer**
The first request to an edge is a cache miss that fetches from the origin; later requests are served locally until the TTL expires or the URL changes. Content addressing (a hash in the filename) makes assets immutable, so they can be cached for a year. Personalized or authenticated responses usually bypass the shared cache unless they are split into a public shell and a private API call. Invalidation is slow and incomplete, so versioned URLs are safer than purging.

**Follow-up questions**
1. Why is cache busting preferred over purging when deploying?
2. What happens to a CDN cache on a cold start?
3. Which responses should never be cached at the edge?

**Common mistakes**
- Serving user-specific HTML through a shared cache.
- Forgetting `Vary` on content negotiation.
- Assuming a purge propagates everywhere instantly.

## When is sharding the right next step?

**Difficulty:** advanced
**Tags:** sharding, partitioning, databases
**Topic:** database-sharding

**Options**
- [x] A single primary can no longer absorb writes or data volume, and a workable shard key exists.
- [ ] Read latency is high and a read replica would fix it.
- [ ] You want simpler joins and cross-table transactions.
- [ ] The table has fewer than a million rows and one index.

**Short answer**
Shard when one primary can no longer absorb write volume or data size, and choose a shard key that spreads load without making common queries cross-shard.

**Detailed answer**
Sharding splits rows across independent databases, so each shard owns a subset of writes. It is a one-way complexity door: cross-shard joins, distributed transactions, and rebalancing all become application problems. A poor shard key creates hotspots, such as sharding by country when one country dominates. Exhaust simpler options first: indexes, query fixes, caching, read replicas, and archiving. When you do shard, plan the resharding path and keep the key stable.

**Follow-up questions**
1. What makes a shard key good or bad?
2. How do you handle a query that must read every shard?
3. Why is sharding not a solution for read-heavy traffic?

**Common mistakes**
- Sharding before fixing a slow query or a missing index.
- Choosing a key that concentrates writes on one shard.
- Underestimating cross-shard reporting and transactions.

## What does a read replica improve, and what does it not?

**Difficulty:** intermediate
**Tags:** replication, databases, consistency
**Topic:** replication

**Options**
- [x] It offloads reads and improves read availability, but lag means reads can be stale.
- [ ] It removes replication lag and guarantees linearizable reads.
- [ ] It increases write throughput on the primary automatically.
- [ ] It eliminates the need for backups because every replica is a backup.

**Short answer**
Read replicas absorb read traffic and provide a standby for failover, but replication lag allows stale reads and every write still goes to the primary.

**Detailed answer**
Asynchronous replication ships the primary's log to replicas after commit, so a replica can trail by milliseconds or seconds under load. Read-your-writes can break if a client reads from a replica immediately after writing. Synchronous replication reduces staleness at the cost of write latency and availability when a replica is slow. Replicas are not backups: a bad write is replicated too, so you still need point-in-time recovery.

**Follow-up questions**
1. How do you guarantee read-your-writes with replicas?
2. What is the difference between failover and backup?
3. When does a replica make writes slower?

**Common mistakes**
- Sending all reads to replicas and expecting fresh data.
- Treating a replica as a disaster-recovery backup.
- Ignoring replica lag during a failover drill.

## What does CAP force you to choose during a network partition?

**Difficulty:** advanced
**Tags:** cap, consistency, distributed-systems
**Topic:** cap-theorem

**Options**
- [x] Whether to keep serving possibly stale data (AP) or reject requests to stay consistent (CP).
- [ ] Whether to use SQL or NoSQL for the whole system.
- [ ] Whether to scale vertically or horizontally.
- [ ] Whether to cache reads or writes.

**Short answer**
CAP says that when a network partition occurs you must choose between availability and strict consistency; partitions themselves are not optional.

**Detailed answer**
Consistency in CAP means linearizability: every read sees the most recent completed write. Under a partition, a node that cannot reach its peers either answers with local data (available but possibly stale) or refuses to answer (consistent but unavailable). Most systems are neither purely CP nor AP; the choice can be per operation. PACELC extends this: even without partitions, you trade latency against consistency.

**Follow-up questions**
1. Why is "CA" not a real option for a distributed system?
2. How does PACELC change the discussion?
3. Give an operation that should be CP and one that should be AP.

**Common mistakes**
- Saying a system "guarantees CAP".
- Treating consistency as a single binary property.
- Forgetting that a partition is a network failure, not a design choice.

## Which consistency guarantee is the strongest?

**Difficulty:** advanced
**Tags:** consistency, distributed-systems
**Topic:** consistency-models

**Options**
- [x] Linearizability: every read sees the latest completed write, as if there were one copy.
- [ ] Read-your-writes: every client sees its own writes immediately.
- [ ] Eventual consistency: replicas converge, with no ordering guarantee.
- [ ] Causal consistency: unrelated writes are ordered globally.

**Short answer**
Linearizability is the strongest model: all operations appear instantaneous and globally ordered, as if the data lived in one copy.

**Detailed answer**
Weaker models buy availability and latency by relaxing that guarantee. Read-your-writes only promises a client sees its own updates, not other clients' concurrent ones. Causal consistency preserves cause-and-effect ordering but allows concurrent writes to be seen in different orders. Eventual consistency only promises convergence, not when. Choose the weakest model the product can tolerate, and make stale reads visible in the UI when they are possible.

**Follow-up questions**
1. What breaks when a user reads their own write from a stale replica?
2. How do session tokens or version numbers help?
3. Where does monotonic-read consistency fit?

**Common mistakes**
- Calling a system "strongly consistent" without naming the model.
- Using linearizability where eventual consistency would meet the requirement.
- Assuming causality and linearizability are the same.

## Why does consistent hashing reduce reshuffling when a node joins?

**Difficulty:** intermediate
**Tags:** consistent-hashing, sharding, caching
**Topic:** consistent-hashing

**Options**
- [x] Keys and nodes share a ring, so adding a node moves only the keys in its arc.
- [ ] It stores every key on every node, so no keys move at all.
- [ ] It rehashes keys with a counter that changes whenever nodes change.
- [ ] It sorts keys by timestamp so only old keys move.

**Short answer**
With a hash ring, a node owns one arc, so joining or leaving moves only that arc's keys instead of remapping nearly every key.

**Detailed answer**
Modulo hashing spreads keys but remaps most of them when the node count changes, which wrecks caches and forces mass data movement. Consistent hashing assigns both keys and nodes to a ring; a key belongs to the next node clockwise. Adding a node splits one arc, so only that fraction moves. Virtual nodes smooth uneven distribution and let smaller machines take proportionally fewer keys. Replication places copies on the next N nodes.

**Follow-up questions**
1. Why are virtual nodes needed?
2. What happens to in-flight requests when a node leaves?
3. How does consistent hashing interact with replication?

**Common mistakes**
- Using modulo hashing for a cluster that resizes.
- Skipping virtual nodes and creating hot spots.
- Assuming consistent hashing makes rebalancing free.

## What problem does a message queue solve between producer and consumer?

**Difficulty:** intermediate
**Tags:** queues, messaging, backpressure
**Topic:** message-queues

**Options**
- [x] It decouples their rates: the producer enqueues work and the consumer drains it later.
- [ ] It makes processing synchronous so the producer waits for the result.
- [ ] It guarantees the consumer never processes a message twice.
- [ ] It removes the need for idempotent handlers.

**Short answer**
A queue buffers work so producers and consumers can run at different rates, absorbing spikes and surviving consumer downtime.

**Detailed answer**
The queue turns a synchronous call into durable, retryable work. Latency between enqueue and processing becomes acceptable only for tasks that do not need an immediate response. Delivery is usually at-least-once, so consumers must be idempotent; exactly-once is a property of a specific broker and processing design, not a free default. You also inherit operational concerns: dead-letter queues, visibility timeouts, ordering, and monitoring queue depth.

**Follow-up questions**
1. When is asynchronous processing the wrong choice?
2. How do you handle a poison message?
3. What does at-least-once delivery require from consumers?

**Common mistakes**
- Assuming a queue guarantees exactly-once processing.
- Ignoring queue depth until the backlog is unrecoverable.
- Retrying non-idempotent work without a dedupe key.

## Which statement about a token bucket is correct?

**Difficulty:** intermediate
**Tags:** rate-limiting, throttling, redis
**Topic:** rate-limiting

**Options**
- [x] It allows bursts up to the bucket size while enforcing a long-run average refill rate.
- [ ] It allows exactly one request per second with no bursts ever.
- [ ] It counts requests per fixed window and resets on the hour.
- [ ] It blocks all traffic once any client exceeds the limit.

**Short answer**
A token bucket refills at a steady rate and lets a client spend saved tokens in a burst, which matches real traffic better than a hard fixed window.

**Detailed answer**
The bucket holds at most N tokens; each request consumes one and refill adds tokens per second. Idle clients accumulate allowance, so short bursts pass while the long-run rate is capped. In a distributed system the bucket state must live in a shared store, and the update must be atomic or two requests can spend the same token. Fixed windows allow double bursts at the boundary; sliding windows smooth that but cost more state.

**Follow-up questions**
1. How do you implement a token bucket atomically in Redis?
2. Why does a fixed window allow double the intended rate at boundaries?
3. What should a rate limiter return, and with which headers?

**Common mistakes**
- Reading and writing the bucket in two separate operations.
- Limiting globally instead of per tenant or per key.
- Returning 500 instead of 429 with a retry hint.

## What belongs in an API gateway?

**Difficulty:** intermediate
**Tags:** api-gateway, architecture, security
**Topic:** api-gateway

**Options**
- [x] Cross-cutting edge concerns: auth, routing, rate limits, TLS termination, and aggregation.
- [ ] Domain business rules and database transactions for each service.
- [ ] The primary database schema and migrations.
- [ ] Client-side rendering and bundle splitting.

**Short answer**
An API gateway centralizes edge concerns such as authentication, routing, rate limiting, TLS termination, and request aggregation so services do not each rebuild them.

**Detailed answer**
The gateway is a reverse proxy with policy. It validates tokens, applies quotas, routes by path or version, and can aggregate several backend calls into one client response. Keeping domain logic out matters: a gateway that owns business rules becomes a distributed monolith and a deployment bottleneck. The trade-off is a new hop, a potential single point of failure, and configuration that must be deployed carefully. Observability at the gateway is often where you first see abuse.

**Follow-up questions**
1. When does a gateway become a bottleneck?
2. Where should authorization live: gateway or service?
3. How does a backend-for-frontend differ from an API gateway?

**Common mistakes**
- Putting business rules in the gateway.
- Trusting the gateway to authorize every operation without service checks.
- Making the gateway a single point of failure.

## When is a modular monolith the better choice?

**Difficulty:** intermediate
**Tags:** microservices, architecture, monolith
**Topic:** monolith-vs-microservices

**Options**
- [x] Early in a product's life, when boundaries are moving and one team owns the deploy.
- [ ] When each team needs an independent release cadence and separate scaling.
- [ ] When you want the most network hops per request.
- [ ] When you want cross-service transactions to be simpler.

**Short answer**
A modular monolith is usually better early, when domain boundaries are still changing and one team can deploy the whole system, because it keeps refactoring and transactions cheap.

**Detailed answer**
Microservices trade in-process calls for network calls, which adds latency, partial failure, versioning, and operational overhead. That price is justified when independent scaling, isolation, or team ownership outweighs it. A modular monolith keeps clear internal boundaries without paying the distributed-systems tax, and a boundary that proves stable can be extracted later. Most "microservice" problems are really boundary problems, which a monolith surfaces sooner.

**Follow-up questions**
1. What signals that a module is ready to become a service?
2. How do you enforce module boundaries inside a monolith?
3. What operational costs appear on day one of microservices?

**Common mistakes**
- Choosing microservices before the domain is understood.
- Calling a tangled codebase "modular" because folders exist.
- Assuming a monolith cannot scale horizontally.

## Which workload most clearly favors a document store?

**Difficulty:** intermediate
**Tags:** sql, nosql, data-modeling
**Topic:** sql-vs-nosql

**Options**
- [x] Read-mostly aggregates fetched whole, with a flexible per-document shape.
- [ ] Multi-table reporting with ad-hoc joins and strong constraints.
- [ ] Financial transfers that need multi-row atomicity.
- [ ] A stable relational schema that changes once a year.

**Short answer**
Document stores fit read-mostly aggregates that are fetched as a whole and whose shape varies, because the document matches the access pattern and avoids joins.

**Detailed answer**
Relational databases excel when relationships, constraints, and ad-hoc joins matter, and when multi-row transactions are required. Document stores model around an aggregate: one read returns a complete object, and the schema can vary per document. The cost appears when data needs to be joined across documents, when the same fact is duplicated in many documents, and when transactions span aggregates. Choose by access pattern and consistency needs, not by popularity.

**Follow-up questions**
1. How do you model a many-to-many relationship in a document store?
2. What happens when an aggregate grows without bound?
3. Which guarantees are harder in a document store?

**Common mistakes**
- Choosing NoSQL to avoid schema design entirely.
- Duplicating data without a plan to keep copies consistent.
- Assuming one database must serve every workload.

## What does a B-tree index cost you?

**Difficulty:** intermediate
**Tags:** indexing, databases, performance
**Topic:** indexing

**Options**
- [x] Extra storage and slower writes, because every insert, update, and delete maintains the index.
- [ ] Nothing: indexes only speed up reads and have no write cost.
- [ ] It replaces the primary key.
- [ ] It makes every query use the index regardless of predicates.

**Short answer**
An index speeds up matching reads but costs storage and write throughput, since every write must also maintain the index structure.

**Detailed answer**
A B-tree keeps keys sorted so equality and range lookups avoid a full scan. Each additional index adds pages to store and work to every write, and unused indexes are pure overhead. The planner only uses an index when it estimates a benefit; low-selectivity predicates, functions on the column, or a type mismatch can prevent it. Composite indexes also depend on column order: a leading column must match for the index to help.

**Follow-up questions**
1. Why does a function on an indexed column often prevent index use?
2. How does column order in a composite index affect queries?
3. When is a full table scan actually faster?

**Common mistakes**
- Adding indexes for every column "just in case".
- Assuming an index is used because it exists.
- Ignoring the write cost on a write-heavy table.

## What distinguishes a reverse proxy from a forward proxy?

**Difficulty:** beginner
**Tags:** proxy, networking, security
**Topic:** forward-and-reverse-proxy

**Options**
- [x] A reverse proxy represents servers to clients; a forward proxy represents clients to servers.
- [ ] A reverse proxy encrypts traffic; a forward proxy only compresses it.
- [ ] A forward proxy is always deployed inside the server rack.
- [ ] They are identical and the names are interchangeable.

**Short answer**
A forward proxy sits in front of clients and makes requests on their behalf; a reverse proxy sits in front of servers and handles requests from clients.

**Detailed answer**
Forward proxies are used for egress control, caching, and hiding client identity. Reverse proxies are used for ingress: TLS termination, routing, caching, compression, and shielding backends. Both are intermediaries, but direction determines trust and policy. A reverse proxy sees client traffic addressed to your domain, so it is the natural place for WAF rules and rate limits. Confusing the two leads to putting egress controls on the ingress path, or vice versa.

**Follow-up questions**
1. Where would you place authentication: forward or reverse proxy?
2. How does a reverse proxy interact with WebSockets?
3. What does a proxy hide, and from whom?

**Common mistakes**
- Using the terms interchangeably.
- Forgetting that a reverse proxy must forward the original client IP.
- Assuming a proxy makes traffic automatically secure.

## Why should a liveness check be shallow?

**Difficulty:** advanced
**Tags:** health-checks, kubernetes, reliability
**Topic:** heartbeats-and-health-checks

**Options**
- [x] It should report only that the process is alive; deep dependency checks belong in readiness.
- [ ] It should query every dependency so failures restart the process immediately.
- [ ] It should run the full test suite before responding.
- [ ] It should be disabled in production to avoid load.

**Short answer**
A liveness check should only prove the process is running, because a slow dependency must not trigger a restart loop; readiness owns dependency checks.

**Detailed answer**
Liveness answers "should this container be restarted?" If it checks a database and the database blips, every replica restarts at once, turning a dependency problem into an outage. Readiness answers "should this instance receive traffic?" and can include dependency checks, removing the instance from rotation without killing it. Startup probes handle slow boot separately. The checks must be cheap, because they run constantly.

**Follow-up questions**
1. What happens if a liveness probe times out during a deploy?
2. How does readiness interact with graceful shutdown?
3. Why can a deep liveness probe cause a thundering herd of restarts?

**Common mistakes**
- Putting database checks in liveness.
- Setting a timeout shorter than normal GC pauses.
- Forgetting to add a startup probe for slow-starting services.

## How does an idempotency key prevent duplicate side effects?

**Difficulty:** advanced
**Tags:** idempotency, payments, reliability
**Topic:** idempotency

**Options**
- [x] The server records the key and result, so a retry with the same key returns the original result.
- [ ] The client stops retrying after the first timeout.
- [ ] The database rejects every second request automatically.
- [ ] The queue deletes duplicates before they are enqueued.

**Short answer**
The server stores the idempotency key with its result; a retry carrying the same key returns that stored result instead of repeating the side effect.

**Detailed answer**
Network timeouts make "did it succeed?" ambiguous, so clients retry. Without a key, a retried payment charges twice. The server must claim the key atomically before doing the work, persist the outcome, and return the same response for repeats. The key must be scoped to the operation and stored long enough to cover realistic retries. Concurrent requests with the same key should either wait or return a conflict, not run twice.

**Follow-up questions**
1. What should happen if two requests with the same key arrive simultaneously?
2. How long should idempotency records be retained?
3. Why is a random request id not enough on its own?

**Common mistakes**
- Checking the key after performing the side effect.
- Letting the client generate a new key on every retry.
- Storing the key without storing the response.

## What is a Bloom filter's defining trade-off?

**Difficulty:** intermediate
**Tags:** bloom-filter, probabilistic, databases
**Topic:** bloom-filters

**Options**
- [x] It answers "definitely not present" or "possibly present" in little space, with false positives but no false negatives.
- [ ] It stores every element exactly, so lookups are always correct.
- [ ] It supports deletion of any element without rebuilding.
- [ ] It returns false negatives to keep memory low.

**Short answer**
A Bloom filter uses a small bit array and several hashes to rule out absent keys cheaply, accepting false positives in exchange for very low memory.

**Detailed answer**
Inserting a key sets several bits; a lookup says "possibly present" if all are set. Collisions can make an absent key look present, so a hit must be verified against the real store. A miss is definitive, which is why Bloom filters guard disk reads and database lookups. Standard Bloom filters cannot delete safely; counting variants can, with more space. The false-positive rate grows as the filter fills, so sizing and rebuilds matter.

**Follow-up questions**
1. Why can a Bloom filter not delete a key safely?
2. How do you size a filter for a target false-positive rate?
3. Where would you place a Bloom filter in front of a database?

**Common mistakes**
- Treating a "possibly present" answer as proof of existence.
- Deleting bits to remove an element.
- Reusing a filter after it is saturated.

## Why is a distributed transaction across services expensive?

**Difficulty:** advanced
**Tags:** distributed-transactions, sagas, consistency
**Topic:** distributed-transactions

**Options**
- [x] It needs coordination (two-phase commit or a saga) to agree on commit or compensate.
- [ ] It requires no coordination because each service commits independently.
- [ ] It is always faster than a single-database transaction.
- [ ] It removes the need for idempotent retries.

**Short answer**
A cross-service transaction needs coordination to agree on commit or to compensate on failure, which adds latency, locks, and new failure modes.

**Detailed answer**
Two-phase commit asks every participant to prepare, then commit, holding locks while waiting; a coordinator failure can leave participants blocked. Sagas avoid long locks by running local transactions and publishing events, then compensating when a later step fails. Compensation is business logic, not a rollback, so it must be designed. Both approaches need idempotent steps and a way to handle partial failure. The cheapest fix is often to keep the invariant inside one service boundary.

**Follow-up questions**
1. When would you choose a saga over two-phase commit?
2. How do you make a compensating action safe to retry?
3. How do you detect a saga that is stuck?

**Common mistakes**
- Assuming a saga rolls back like a database transaction.
- Ignoring partial failure between steps.
- Designing compensation without idempotency.
