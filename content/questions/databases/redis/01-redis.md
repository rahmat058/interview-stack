---
lesson: redis
---

## Why is Redis a poor choice as the only system of record for orders?

**Difficulty:** advanced
**Tags:** redis, persistence, replication, durability

**Options**
- [x] Replication is asynchronous and AOF `everysec` can lose recent writes, so a failover or crash can drop committed orders.
- [ ] Redis cannot store JSON documents or values larger than 512 MB, so an order cannot be represented.
- [ ] Redis has no persistence options at all, so every restart starts from an empty dataset.
- [ ] Redis rejects all writes whenever a replica is connected to the primary.

**Short answer**
Async replication plus bounded AOF fsync means a crash or failover can lose recent writes. Order data belongs in a durable database; Redis is the fast path.

**Detailed answer**
Redis persistence is real but bounded. RDB snapshots lose everything since the last snapshot, and AOF with `appendfsync everysec` can lose about a second of writes. Replication is asynchronous, so a promoted replica may not have the last writes from the failed primary. Eviction can also remove keys when `maxmemory` is reached. Use PostgreSQL or MongoDB as the source of truth and cache or coordinate through Redis. If Redis must hold a write, write it to the durable database first, then update Redis.

**Follow-up questions**
1. What does `WAIT` guarantee, and what does it not guarantee?
2. How does `min-replicas-to-write` change the availability trade-off?
3. Which data in this lesson is safe to lose on a Redis restart?

**Common mistakes**
- Calling AOF "durable" without stating the fsync window.
- Assuming a replica is caught up at the moment of failover.
- Storing the only copy of a cart or order in Redis.

## What causes a cache stampede, and how do you prevent it?

**Difficulty:** intermediate
**Tags:** redis, caching, stampede, single-flight

**Options**
- [x] Many readers miss the same key and query the database at once; use a short lock, request coalescing, or early recomputation.
- [ ] A key has no TTL and grows forever; delete it manually on a schedule.
- [ ] A replica lags behind the primary; route every read to the primary.
- [ ] A Cluster reshard moves slots; pause all clients during the migration.

**Short answer**
A stampede is a synchronized cache miss. Protect the database with a short lock or single-flight load, TTL jitter, and early recomputation for hot keys.

**Detailed answer**
When a popular key expires or is deleted, every concurrent request misses and calls the database. If the key is hot enough, the database sees a spike far above normal traffic. A short `SET NX PX` lock lets one request rebuild the value while others wait and retry. Request coalescing inside the process achieves the same result. TTL jitter prevents mass expiry, and probabilistic early expiration refreshes a hot key before it disappears. Always bound the retry loop and add a circuit breaker so a slow database does not turn into a queue of waiting requests.

**Follow-up questions**
1. How does TTL jitter prevent an avalanche?
2. What is the difference between stampede, penetration, and avalanche?
3. Why can a lock make latency worse if the lock TTL is too long?

**Common mistakes**
- Letting every request rebuild the same key.
- Using the same TTL for every product key.
- Retrying immediately in a tight loop when the lock is held.

## Why do multi-key Lua scripts and transactions fail in Redis Cluster?

**Difficulty:** advanced
**Tags:** redis, cluster, lua, hash-tags

**Options**
- [x] All keys must hash to the same slot; use a hash tag such as `{user:42}` to colocate related keys.
- [ ] Cluster disables Lua entirely, so scripts must run on a single standalone instance.
- [ ] Lua scripts in Cluster can only read keys and cannot perform writes.
- [ ] Cluster rejects every key longer than 64 characters.

**Short answer**
Cluster requires multi-key operations to stay in one hash slot. A hash tag in braces forces related keys into the same slot.

**Detailed answer**
Redis Cluster maps each key to one of 16,384 slots with CRC16. A script, `MULTI` transaction, or command that touches multiple keys must address keys in the same slot, or the node returns `CROSSSLOT`. The hash tag is the part inside braces: `shop:cart:{user:42}` and `shop:cart:{user:42}:lock` share `{user:42}` and are colocated. Design the key schema around the operations you need to make atomic. If the keys cannot be colocated, move the operation to the application, use a single-shard key, or avoid the cross-key transaction.

**Follow-up questions**
1. How does the client library route a key to the correct shard?
2. What is the difference between `MOVED` and `ASK`?
3. When would you deliberately avoid a hash tag?

**Common mistakes**
- Assuming Cluster supports arbitrary multi-key transactions.
- Putting a random suffix before the hash tag, which changes the slot.
- Using `{user:42}` in one key and `{42}` in another.

## Which command pattern avoids blocking the Redis event loop on a large keyspace?

**Difficulty:** intermediate
**Tags:** redis, performance, scan, unlink

**Options**
- [x] Iterate with `SCAN` and delete large values with `UNLINK` instead of using `KEYS` and `DEL`.
- [ ] Use `KEYS` with a narrow pattern and delete each match in a loop.
- [ ] Run `FLUSHALL` during low traffic to reset the keyspace.
- [ ] Read the largest hash with `HGETALL` and filter it in the application.

**Short answer**
`SCAN` iterates incrementally and `UNLINK` frees large values in the background. `KEYS`, `HGETALL` on huge values, and `DEL` on big keys block the shard.

**Detailed answer**
Redis executes commands on one thread per shard. `KEYS` scans the entire keyspace in one command, and `DEL` on a large value frees the whole object synchronously. Both block every other client on that shard for the duration. `SCAN` returns a cursor and a bounded batch, so the application can iterate without one long pause. `UNLINK` removes the key from the keyspace and reclaims memory in a background thread. Use `HSCAN`, `SSCAN`, and `ZSCAN` for large containers. Batch work and yield between batches.

**Follow-up questions**
1. Why is `SCAN` not guaranteed to return every key exactly once?
2. When is `DEL` acceptable?
3. How do big keys affect replication and snapshots?

**Common mistakes**
- Running `KEYS *` in production.
- Calling `HGETALL` on a hash with millions of fields.
- Deleting a huge key with `DEL` during peak traffic.

## Which eviction policy fits a pure cache, and which fits a critical queue?

**Difficulty:** intermediate
**Tags:** redis, memory, eviction, operations

**Options**
- [x] Use `allkeys-lru` for the cache and `noeviction` for the queue, with memory alerts before writes fail.
- [ ] Use `noeviction` for the cache and `allkeys-random` for the queue.
- [ ] Use `volatile-ttl` for both, because every key should have a TTL.
- [ ] Use `allkeys-lfu` for the queue and `volatile-lru` for the cache.

**Short answer**
A cache can evict anything, so `allkeys-lru` or `allkeys-lfu` is appropriate. A critical queue cannot lose entries, so `noeviction` plus alerting is safer.

**Detailed answer**
The eviction policy decides what Redis does when `maxmemory` is reached. `allkeys-lru` evicts the least recently used key and is a sensible default for a cache. `allkeys-lfu` favors stable hot keys. `noeviction` rejects writes instead of deleting data, which protects a queue, lock, or session store but turns memory pressure into application errors. The safest production design is to separate cache and critical coordination workloads onto different instances, because one policy cannot be correct for both. Alert on `used_memory` well before the limit.

**Follow-up questions**
1. What happens to writes when `noeviction` is reached?
2. Why can `volatile-lru` behave like `noeviction` for keys without a TTL?
3. How does `maxmemory-samples` affect LRU accuracy?

**Common mistakes**
- Leaving `maxmemory` unset and letting the host OOM killer act.
- Using `allkeys-lru` on a queue and silently dropping jobs.
- Mixing cache and lock keys on one instance with one policy.

## When should you use Streams instead of Pub/Sub?

**Difficulty:** intermediate
**Tags:** redis, streams, pubsub, messaging

**Options**
- [x] When events must survive a disconnected consumer and be replayed or acknowledged.
- [ ] When you need the lowest possible latency and can drop messages.
- [ ] When every subscriber must receive every message but persistence is irrelevant.
- [ ] When you want Redis to guarantee exactly-once delivery without idempotency.

**Short answer**
Use Streams when events must persist, be replayed, and be acknowledged by consumer groups. Use Pub/Sub for fire-and-forget notifications.

**Detailed answer**
Pub/Sub broadcasts to currently connected subscribers and stores nothing. If a subscriber is disconnected, the message is gone. Streams append entries to a log, let consumer groups read with `XREADGROUP`, track pending entries, and acknowledge with `XACK`. That supports replay and recovery after a worker crash. Streams still provide at-least-once delivery in practice, so handlers must be idempotent. Use Pub/Sub for cache invalidation or presence notifications, and Streams or a dedicated queue for order events and background jobs.

**Follow-up questions**
1. What happens to a Pub/Sub message when no subscriber is connected?
2. How does `XAUTOCLAIM` recover a pending Stream entry?
3. Why is exactly-once delivery still an application responsibility?

**Common Mistakes**
- Using Pub/Sub for money-critical events.
- Forgetting to `XACK` after processing.
- Assuming Streams give exactly-once delivery without idempotency keys.
