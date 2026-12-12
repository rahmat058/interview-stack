---
lesson: kafka-and-rabbitmq
---

## What ordering guarantee does Kafka actually provide?

**Difficulty:** intermediate
**Tags:** kafka, partitions, ordering, keys

**Options**
- [x] Order is guaranteed only within a partition, and records with the same key are routed to the same partition.
- [ ] Order is guaranteed across the entire topic regardless of partition or key.
- [ ] Order is guaranteed only when the producer uses `acks=0`.
- [ ] Order is guaranteed per consumer group but not per partition.

**Short answer**
Kafka preserves order only inside one partition. Use the aggregate id as the key so related events share a partition.

**Detailed answer**
A topic is split into partitions, and each partition is an append-only log with a total order. The producer chooses a partition from the record key, so two events with key `order-42` go to the same partition and retain their order. Two events with different keys can land on different partitions and have no defined relative order. A null key usually round-robins across partitions, which silently breaks per-order ordering. Ordering is also limited by consumer processing: parallel handling of records from the same partition can reorder side effects.

**Follow-up questions**
1. What happens to key-to-partition mapping when you increase the partition count?
2. Why can a consumer group with more consumers than partitions leave some consumers idle?
3. How do you preserve ordering while processing records concurrently?

**Common mistakes**
- Using a random or null key for aggregate events.
- Assuming topic-wide ordering in an interview answer.
- Increasing partitions without planning the key remapping.

## Which producer settings protect a payment event from broker failure?

**Difficulty:** advanced
**Tags:** kafka, producer, replication, acks, isr

**Options**
- [x] `acks=all` with `replication.factor=3` and `min.insync.replicas=2`, plus an idempotent producer.
- [ ] `acks=0` with a single replica so the write returns as fast as possible.
- [ ] `acks=1` and unlimited retries, because the leader is always durable.
- [ ] `acks=all` with `replication.factor=1`, because replication is handled by the consumer.

**Short answer**
Use `acks=all`, three replicas, a minimum ISR of two, and an idempotent producer. The write is acknowledged only after enough replicas have it.

**Detailed answer**
`acks=all` waits for all in-sync replicas. With `replication.factor=3` and `min.insync.replicas=2`, the topic can tolerate one replica failure and still accept writes. If the ISR drops below two, the broker rejects writes rather than accepting data that could be lost when a new leader is elected. `enable.idempotence=true` prevents duplicate records when the producer retries after a timeout. `acks=1` only waits for the leader, so a leader failure can lose the write. `acks=0` provides no confirmation at all.

**Follow-up questions**
1. What happens when the ISR falls below `min.insync.replicas`?
2. Why does an idempotent producer still need consumer idempotence?
3. What is an unclean leader election, and when might you allow it?

**Common mistakes**
- Using `acks=1` for money events.
- Setting `min.insync.replicas=1` while claiming fault tolerance.
- Assuming producer idempotence makes the consumer side effect exactly-once.

## Why is at-least-once delivery the usual Kafka default, and how do you make it safe?

**Difficulty:** advanced
**Tags:** kafka, delivery-semantics, idempotency, offsets

**Options**
- [x] The consumer processes a record and then commits the offset, so a crash between the two can replay the record; an idempotent handler makes that harmless.
- [ ] Kafka deletes a record immediately after delivery, so a duplicate can only happen on the producer side.
- [ ] At-least-once means every record is delivered exactly once because offsets are transactional.
- [ ] The consumer commits the offset before processing, so a crash loses the record but never duplicates it.

**Short answer**
Processing before committing gives at-least-once: a crash can replay the record. Deduplicate with an event id and apply the side effect idempotently.

**Detailed answer**
If the consumer commits first, a crash before the side effect gives at-most-once and loses the message. If it processes first and commits after, a crash before the commit replays the record and gives at-least-once. Since duplicates are possible, the handler needs a durable dedupe key, such as a unique `(consumer, event_id)` row inserted in the same transaction as the side effect. Kafka transactions can make Kafka reads and writes atomic, but an external email provider or payment API still needs an idempotency key. Exactly-once is an end-to-end property, not a broker setting alone.

**Follow-up questions**
1. Where should the dedupe row and the side effect be written?
2. What can Kafka transactions make atomic, and what can they not?
3. Why is committing before processing dangerous?

**Common mistakes**
- Using `enable.auto.commit=true` and assuming the commit happens after processing.
- Deduping in memory, which is lost on restart.
- Claiming exactly-once without covering external side effects.

## Why use the transactional outbox pattern with Kafka?

**Difficulty:** advanced
**Tags:** kafka, outbox, dual-write, transactions

**Options**
- [x] It writes the database change and the event in one transaction, so a crash cannot leave the database updated without the event.
- [ ] It makes Kafka store the database rows directly, removing the need for PostgreSQL.
- [ ] It removes the need for consumer idempotence because the outbox is exactly-once.
- [ ] It publishes the event first and rolls back Kafka if the database commit later fails.

**Short answer**
The outbox closes the dual-write gap. The state change and the event row commit together; a relay or CDC process publishes the event, and consumers dedupe.

**Detailed answer**
Writing PostgreSQL and Kafka are two separate systems, so a crash can commit one and not the other. Publishing first and then failing the database commit sends a false event. Committing first and failing the publish leaves the system inconsistent. The outbox table is written inside the same database transaction as the business change. A relay polls unpublished rows with `FOR UPDATE SKIP LOCKED`, or a CDC connector tails the database log, and publishes them. The relay can retry safely because the event id is stable and consumers dedupe on it. The outbox does not make consumers exactly-once by itself.

**Follow-up questions**
1. Why is `FOR UPDATE SKIP LOCKED` useful for an outbox relay?
2. How does CDC differ from polling the outbox table?
3. When can outbox rows be deleted?

**Common mistakes**
- Publishing to Kafka inside the database transaction and assuming it is atomic.
- Deleting the outbox row before the publish is acknowledged.
- Forgetting to dedupe consumers, so relay retries duplicate side effects.

## What causes a Kafka consumer rebalance, and why can long processing trigger one?

**Difficulty:** intermediate
**Tags:** kafka, consumer-groups, rebalance, max-poll-interval

**Options**
- [x] A member joining, leaving, or failing to call `poll()` within `max.poll.interval.ms` causes partitions to be reassigned.
- [ ] A producer changing its key causes every consumer group to rebalance immediately.
- [ ] Rebalances happen only when the topic retention period expires.
- [ ] Rebalances are triggered by the consumer committing an offset.

**Short answer**
Rebalances occur when group membership changes or a consumer stops polling past `max.poll.interval.ms`. Keep per-record work bounded or tune the poll settings.

**Detailed answer**
The group coordinator assigns partitions to members. A new consumer, a crashed consumer, a missed heartbeat, or a consumer that spends too long processing without calling `poll()` all trigger a reassignment. During a rebalance, partitions are revoked and may pause. Cooperative sticky assignment reduces the scope, and static membership can avoid a rebalance during a brief rolling restart. `max.poll.records` controls how many records are returned per poll; lower it or move work to a batch handler with heartbeats if processing is slow. Restarting every consumer at once still causes churn.

**Follow-up questions**
1. What is the difference between eager and cooperative rebalancing?
2. How does static membership help during a deploy?
3. When should you use `eachBatch` instead of `eachMessage`?

**Common mistakes**
- Doing a slow external call inside `eachMessage` without tuning poll settings.
- Deploying all consumers simultaneously and causing a rebalance storm.
- Ignoring rebalance count as a production metric.

## When is RabbitMQ a better fit than Kafka?

**Difficulty:** intermediate
**Tags:** rabbitmq, kafka, routing, task-queue, delay

**Options**
- [x] When you need flexible routing, per-message TTL or priority, delayed retries, and worker acknowledgements for tasks.
- [ ] When you need to replay a week of events to rebuild a projection.
- [ ] When you need one ordered log per tenant with long retention and stream processing.
- [ ] When you need to store every event for analytics with compacted topics.

**Short answer**
RabbitMQ fits task queues and routing: exchanges, bindings, per-message TTL, priority, delayed retries, and acknowledgements. Kafka fits replayable event streams.

**Detailed answer**
RabbitMQ publishes to exchanges, which route to queues by direct, topic, fanout, or header rules. Consumers acknowledge messages individually, and `prefetch` controls backpressure. TTL queues, priority queues, and dead-letter exchanges make retries and delayed work natural. Kafka retains a partitioned log and lets consumer groups replay it, which is better for event history, analytics, and rebuilding projections. Kafka does not natively provide per-message TTL, priority, or delayed delivery. Many systems use Kafka for domain events and RabbitMQ for tasks and provider callbacks.

**Follow-up questions**
1. What does `prefetch` control in RabbitMQ?
2. How do you implement a delayed retry with RabbitMQ?
3. Why is replay harder with RabbitMQ?

**Common mistakes**
- Using RabbitMQ as a long-term event store.
- Using Kafka for per-message delays and priorities without a workaround.
- Running RabbitMQ without `prefetch` or a DLX.

## How should a RabbitMQ consumer handle a failing message?

**Difficulty:** intermediate
**Tags:** rabbitmq, ack, nack, dlq, prefetch

**Options**
- [x] Acknowledge only after the side effect succeeds; `nack` without requeue routes a deterministic failure to a dead-letter exchange.
- [ ] Acknowledge immediately and process asynchronously so the broker never redelivers.
- [ ] Use `nack` with requeue for every failure, including validation errors, so it retries forever.
- [ ] Disable `prefetch` so the broker pushes every message and retries automatically.

**Short answer**
Ack after success, set `prefetch` to bound in-flight work, and use `nack` with requeue false plus a dead-letter exchange for deterministic failures.

**Detailed answer**
An acknowledgement tells RabbitMQ the message is handled. If the consumer crashes before ack, the broker redelivers it. Acking before the side effect turns a crash into message loss. `prefetch` caps unacknowledged messages so one consumer cannot be overwhelmed. For a transient failure, retry with backoff; for a deterministic failure such as invalid input, `nack` with requeue false and let the dead-letter exchange move it to a DLQ. Requeueing a deterministic failure creates a hot loop that starves healthy messages. Monitor the DLQ and give it an owner and replay procedure.

**Follow-up questions**
1. What happens to unacknowledged messages when a consumer disconnects?
2. Why is requeueing a validation error dangerous?
3. How do quorum queues change durability and failover?

**Common mistakes**
- Acking before doing the work.
- Using unlimited prefetch.
- Requeueing every failure without a DLQ.
