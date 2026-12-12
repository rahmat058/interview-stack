---
title: Kafka and RabbitMQ in production
summary: Run Kafka as the event backbone and RabbitMQ as the task router — topics, partitions, replication, producer and consumer reliability, outbox, idempotency, consumer groups, retries and DLQs, delivery semantics, RabbitMQ exchanges and quorum queues, operations, lag, and failure handling.
difficulty: advanced
topic: kafka-and-rabbitmq
catalogTracks: [software-engineering-core, backend-system-design, must-know-checklist]
tags: [kafka, rabbitmq, event-streaming, messaging, partitions, consumer-groups, idempotency, outbox, delivery-guarantees]
objectives:
  - Choose Kafka or RabbitMQ for a given delivery and routing requirement
  - Design topics, keys, partitions, retention, and replication for ordering and scale
  - Make producers and consumers reliable with idempotence, outbox, retries, and DLQs
  - Explain at-most-once, at-least-once, and effectively-once delivery
  - Operate brokers, consumer groups, lag, ISR, failover, and RabbitMQ queues
---

## Overview

Kafka is a durable, partitioned event log. Producers append events to topics, consumers read them at their own pace, and retention decides how long the log remains replayable. RabbitMQ is a message broker built around exchanges, queues, bindings, acknowledgements, and flexible routing. Both move messages; they solve different problems.

The real life example in this lesson is the `shop.example.com` order platform. Kafka is the event backbone: `orders.events.v1`, `payments.events.v1`, and `inventory.events.v1` feed the notification service, the analytics pipeline, and the read-model projector. RabbitMQ handles task routing: send an email, generate a PDF, resize an image, and retry a failed provider call on a delay. PostgreSQL owns orders and payments. MongoDB stores flexible order documents and review content. Redis caches sessions and product reads. Express and NestJS services produce and consume both systems.

The design goal is to make every event replayable, every consumer duplicate-safe, and every failure observable. Kafka gives ordering per partition and retention; RabbitMQ gives per-message routing, acknowledgement, and dead-lettering.

## What Kafka does — and what it does not do

| Kafka does | Why it matters |
| --- | --- |
| Durable, append-only log with retention | Consumers can replay and rebuild projections |
| Topics split into partitions | Horizontal scale and parallel consumption |
| Ordering within a partition | A key such as `orderId` serializes related events |
| Replication and leader election | A broker failure does not lose the committed log |
| Consumer groups and offsets | Many workers share a topic and resume after restart |
| Log compaction | Keep the latest value per key for state-like topics |
| Transactions and idempotent producers | No duplicates from producer retries; atomic read-process-write |
| Kafka Connect and Streams | Source/sink integration and stream processing without custom code |

| Kafka does not do by itself | Use instead |
| --- | --- |
| Per-message TTL, priority, or delayed delivery | RabbitMQ, a scheduler, or a separate delay topic |
| Rich routing by header or wildcard | RabbitMQ exchanges, or separate Kafka topics |
| Request-response RPC | HTTP, gRPC, or a reply topic with correlation ids |
| Exactly-once side effects outside Kafka | Idempotent consumers, a dedupe table, and the outbox pattern |
| Schema enforcement | A schema registry such as Avro, Protobuf, or JSON Schema |
| Cheap infinite retention | Tiered storage or an object-store archive |
| Global ordering across partitions | A single partition, which caps throughput |
| Automatic partition-count changes without reordering risk | A planned migration with a new key or topic |
| Backup and restore of a database | A durable database plus a tested restore process |

> [!INFO]
> Kafka guarantees order only within one partition, not across a topic. Events for the same aggregate must share a key so they land on the same partition. A null key usually round-robins across partitions and silently breaks per-order ordering.

## The architecture

A Kafka cluster has brokers, a controller quorum, topics, partitions, and replicas. KRaft replaces ZooKeeper for metadata and controller election in modern Kafka. Each partition has one leader and zero or more followers. Producers write to the leader; followers fetch and replicate. Consumers read from the leader by default and track their position with offsets.

```mermaid title="Kafka cluster and consumer group"
flowchart TD
  P[Producers] --> T[Topic orders.events.v1]
  T --> P0[Partition 0 leader]
  T --> P1[Partition 1 leader]
  T --> P2[Partition 2 leader]
  P0 --> R0[Replica on broker 2]
  P1 --> R1[Replica on broker 3]
  P2 --> R2[Replica on broker 1]
  P0 --> CG[Consumer group orders-workers]
  P1 --> CG
  P2 --> CG
  CG --> W1[Worker 1]
  CG --> W2[Worker 2]
  CG --> W3[Worker 3]
```

The in-sync replica set, or ISR, is the set of replicas caught up with the leader. With `replication.factor=3` and `min.insync.replicas=2`, a produce with `acks=all` succeeds only when at least two replicas have the record. If the ISR shrinks below the minimum, the broker rejects writes instead of accepting data that could be lost on failover.

```mermaid title="Ordering by key inside one partition"
sequenceDiagram
  participant P as Producer
  participant K as Partition 3
  participant C as Consumer group
  P->>K: key order-42, order.paid
  P->>K: key order-42, order.shipped
  K-->>C: order.paid at offset 100
  K-->>C: order.shipped at offset 101
```

## Topic and partition design

Topic design is the highest-leverage decision. The key determines ordering and load distribution; the partition count determines maximum consumer parallelism; retention determines replay and storage cost.

| Decision | Guidance | Failure mode |
| --- | --- | --- |
| Key | Use the aggregate id, such as `orderId` or `paymentId` | Null or random keys break per-entity ordering |
| Partitions | Start from target throughput and consumer parallelism | Too few caps consumers; too many increase rebalance and metadata cost |
| Replication | `replication.factor=3` across racks | A single broker failure loses availability |
| Minimum ISR | `min.insync.replicas=2` with `acks=all` | One replica loss can make writes fail or data loss possible |
| Retention | Time or size based on replay requirements | Short retention breaks rebuilds; long retention fills disks |
| Cleanup policy | `delete` for event history; `compact` for latest state | Compaction changes replay semantics |
| Message size | Keep events small and reference large payloads | Large records stress the network, page cache, and consumers |
| Schema | Version every event and enforce compatibility | Producers and consumers drift and break silently |

Use a naming convention that includes the domain, entity, and version: `orders.order.paid.v1` or `orders.events.v1` with an event type header. Keep one event family per topic when consumers need the full stream; split by event type when retention, access control, or volume differs.

> [!WARNING]
> Increasing a topic's partition count changes the key-to-partition mapping for new records. Events for the same order can end up in a different partition from earlier events, breaking ordering. Plan capacity up front, or migrate to a new topic with a deliberate dual-write and replay.

Partition count is also a consumer-group limit: only one consumer in a group reads a given partition at a time. Twelve partitions support at most twelve active consumers in one group. Extra consumers sit idle as a standby pool. More partitions are not free: they increase broker metadata, rebalance time, and end-to-end latency.

## Producers and delivery guarantees

A producer has three reliability levers: acknowledgements, retries, and idempotence. `acks=0` does not wait, `acks=1` waits for the leader, and `acks=all` waits for all in-sync replicas. For order and payment events, use `acks=all`, `enable.idempotence=true`, and a bounded retry policy. Idempotence prevents duplicate records from producer retries within a producer session.

| Guarantee | Producer and consumer behavior | Result |
| --- | --- | --- |
| At-most-once | Commit the offset before processing | A crash loses the message |
| At-least-once | Process, then commit the offset | A crash can process the message twice |
| Effectively-once | At-least-once plus an idempotent consumer and a dedupe store | Duplicates are harmless |

Kafka transactions make read-process-write atomic inside Kafka, but they do not make an external email provider or payment API idempotent. End-to-end effectively-once still needs an idempotency key or a unique constraint on the side effect.

```ts tab="KafkaJS producer" group="producer" groupTitle="Reliable Kafka producers"
import { CompressionTypes, Kafka, logLevel } from "kafkajs";

const kafka = new Kafka({
  clientId: "orders-api",
  brokers: process.env.KAFKA_BROKERS!.split(","),
  logLevel: logLevel.WARN,
});

const producer = kafka.producer({
  idempotent: true,
  maxInFlightRequests: 5,
});

await producer.connect();

export async function publishOrderPaid(order: Order) {
  await producer.send({
    topic: "orders.events.v1",
    acks: -1,
    compression: CompressionTypes.GZIP,
    messages: [
      {
        key: order.id,
        value: JSON.stringify({
          eventId: order.eventId,
          type: "order.paid",
          orderId: order.id,
          amountMinor: order.amountMinor,
        }),
        headers: { "event-id": order.eventId, "schema-version": "1" },
      },
    ],
  });
}
```

```ts tab="Transactional outbox" group="producer"
export async function markOrderPaid(orderId: string, eventId: string) {
  await db.transaction(async (tx) => {
    await tx.query(
      `UPDATE orders SET status = 'paid' WHERE id = $1`,
      [orderId]
    );

    // The event is written in the same transaction as the state change.
    await tx.query(
      `INSERT INTO outbox (id, aggregate_id, topic, payload)
       VALUES ($1, $2, 'orders.events.v1', $3)`,
      [
        eventId,
        orderId,
        JSON.stringify({ eventId, type: "order.paid", orderId }),
      ]
    );
  });
}

export async function relayOutbox() {
  const { rows } = await db.query(
    `SELECT id, aggregate_id, topic, payload
       FROM outbox
      WHERE published_at IS NULL
      ORDER BY created_at
      LIMIT 100
      FOR UPDATE SKIP LOCKED`
  );

  for (const row of rows) {
    await producer.send({
      topic: row.topic,
      acks: -1,
      messages: [{ key: row.aggregate_id, value: row.payload }],
    });

    await db.query(
      `UPDATE outbox SET published_at = now() WHERE id = $1`,
      [row.id]
    );
  }
}
```

```ts tab="NestJS producer" group="producer"
import { Module } from "@nestjs/common";
import { ClientsModule, Transport } from "@nestjs/microservices";

@Module({
  imports: [
    ClientsModule.register([
      {
        name: "KAFKA",
        transport: Transport.KAFKA,
        options: {
          client: {
            clientId: "orders-api",
            brokers: process.env.KAFKA_BROKERS!.split(","),
          },
          producer: { idempotent: true, maxInFlightRequests: 5 },
        },
      },
    ]),
  ],
})
export class KafkaModule {}
```

```ts tab="NestJS emit" group="producer"
import { Inject, Injectable } from "@nestjs/common";
import { ClientKafka } from "@nestjs/microservices";

@Injectable()
export class OrdersService {
  constructor(@Inject("KAFKA") private readonly kafka: ClientKafka) {}

  async pay(order: Order) {
    await this.kafka.emit("orders.events.v1", {
      key: order.id,
      value: {
        eventId: order.eventId,
        type: "order.paid",
        orderId: order.id,
      },
      headers: { "event-id": order.eventId, "schema-version": "1" },
    });
  }
}
```

The outbox pattern closes the dual-write gap: writing the database row and publishing to Kafka are not atomic across two systems. A relay polls the outbox or a CDC connector reads the database log and publishes the event. Consumers dedupe on `eventId`, so a relay retry after a crash is harmless.

Without an outbox, a process can commit the order and crash before publishing the event, or publish the event and crash before committing the order. Both produce a durable inconsistency that is hard to detect. The outbox table makes the event part of the same transaction as the state change.

## Consumers and processing

A consumer group divides partitions among its members. Each partition is assigned to one consumer in the group at a time. Offsets record progress; committing an offset is the promise that the records before it are processed. Kafka does not delete records when a consumer reads them, so a new consumer group can replay from the earliest offset.

```mermaid title="Consumer group distribution"
flowchart LR
  T[orders.events.v1] --> P0[Partition 0]
  T --> P1[Partition 1]
  T --> P2[Partition 2]
  T --> P3[Partition 3]
  P0 --> C1[Consumer 1]
  P1 --> C1
  P2 --> C2[Consumer 2]
  P3 --> C2
```

```ts tab="KafkaJS consumer" group="consumer" groupTitle="Reliable Kafka consumers"
import { Kafka, PartitionAssigners, logLevel } from "kafkajs";

const kafka = new Kafka({
  clientId: "orders-worker",
  brokers: process.env.KAFKA_BROKERS!.split(","),
  logLevel: logLevel.WARN,
});

const consumer = kafka.consumer({
  groupId: "orders-workers",
  sessionTimeout: 30_000,
  heartbeatInterval: 3_000,
  partitionAssigners: [PartitionAssigners.cooperativeSticky],
});

await consumer.connect();
await consumer.subscribe({ topic: "orders.events.v1", fromBeginning: false });

await consumer.run({
  autoCommit: false,
  eachMessage: async ({ topic, partition, message }) => {
    const event = JSON.parse(message.value!.toString());
    await handleOrderEvent(event);

    await consumer.commitOffsets([
      {
        topic,
        partition,
        offset: (Number(message.offset) + 1).toString(),
      },
    ]);
  },
});
```

```ts tab="Idempotent handler" group="consumer"
export async function handleOrderEvent(event: OrderEvent) {
  await db.transaction(async (tx) => {
    const inserted = await tx.query(
      `INSERT INTO processed_events (consumer, event_id)
       VALUES ($1, $2)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      ["orders-workers", event.eventId]
    );

    if (!inserted.rowCount) return;

    await applyOrderEvent(tx, event);
  });
}
```

```ts tab="Retry and DLQ" group="consumer"
export async function processWithRetry(event: OrderEvent) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await handleOrderEvent(event);
    } catch (error) {
      if (attempt === 3) {
        await producer.send({
          topic: "orders.events.v1.dlq",
          acks: -1,
          messages: [
            {
              key: event.orderId,
              value: JSON.stringify({ event, error: String(error) }),
            },
          ],
        });
        return;
      }

      await new Promise((resolve) =>
        setTimeout(resolve, 2 ** attempt * 100 + Math.random() * 100)
      );
    }
  }
}
```

```ts tab="NestJS consumer" group="consumer"
import { Controller } from "@nestjs/common";
import { Ctx, EventPattern, KafkaContext, Payload } from "@nestjs/microservices";

@Controller()
export class OrdersConsumer {
  @EventPattern("orders.events.v1")
  async handle(
    @Payload() event: OrderEvent,
    @Ctx() context: KafkaContext
  ) {
    await handleOrderEvent(event);
  }
}
```

The consumer group protocol assumes a member is alive if it heartbeats within `session.timeout.ms` and calls `poll()` within `max.poll.interval.ms`. Long processing without polling triggers a rebalance and revokes the partition. Keep per-record work bounded, increase `max.poll.interval.ms` deliberately, reduce `max.poll.records`, or switch to `eachBatch` so the consumer can heartbeat while processing.

Use cooperative sticky assignment to reduce stop-the-world rebalances. Static membership with `group.instance.id` keeps a restarted pod in the group during a rolling deploy, avoiding a full rebalance for a brief restart. Even so, a deploy that restarts every consumer at once causes a rebalance storm.

> [!WARNING]
> `enable.auto.commit=true` commits offsets on a timer, not when your handler finishes. A crash after the commit but before the side effect loses the message. Disable auto-commit, process the record, then commit the next offset manually. Duplicates are still possible, so the handler must be idempotent.

Poison messages need a bounded path. Retry transient failures locally with backoff, publish the exhausted event to a dead-letter topic with the error and original headers, and commit the source offset only after the DLQ publish succeeds. A DLQ without an owner, alert, and replay procedure is just a slower data loss.

## RabbitMQ and task queues

RabbitMQ routes messages through exchanges to queues using bindings. A producer publishes to an exchange; the exchange copies the message to every matching queue; consumers acknowledge messages individually. This is a different model from Kafka's partitioned log.

| Concept | Kafka | RabbitMQ |
| --- | --- | --- |
| Storage model | Append-only partitioned log | Queue of messages |
| Consumption | Pull by offset, replayable | Push with per-message ack |
| Routing | Topic plus key | Exchanges, bindings, routing keys |
| Ordering | Per partition | Per queue, with concurrency caveats |
| Retention | Time or size, replayable | Removed after ack |
| Delay and priority | Not native | TTL, priority queues, delayed exchange plugin |
| Scale | Partitions and consumer groups | Queues, prefetch, quorum queues |
| Best fit | Event backbone, replay, analytics | Task distribution, routing, retries |

```ts tab="Publish" group="rabbit" groupTitle="RabbitMQ routing and acknowledgement"
import amqp from "amqplib";

const connection = await amqp.connect(process.env.AMQP_URL!);
const channel = await connection.createChannel();

await channel.assertExchange("orders", "topic", { durable: true });

channel.publish(
  "orders",
  "order.paid",
  Buffer.from(JSON.stringify(event)),
  {
    persistent: true,
    contentType: "application/json",
    messageId: event.eventId,
  }
);
```

```ts tab="Consume" group="rabbit"
await channel.assertQueue("orders.email", { durable: true });
await channel.bindQueue("orders.email", "orders", "order.*");
await channel.prefetch(20);

await channel.consume("orders.email", async (message) => {
  if (!message) return;

  try {
    await sendEmail(JSON.parse(message.content.toString()));
    channel.ack(message);
  } catch {
    channel.nack(message, false, false);
  }
});
```

```ts tab="Dead-letter queue" group="rabbit"
await channel.assertExchange("orders.dlx", "direct", { durable: true });
await channel.assertQueue("orders.email.dlq", { durable: true });
await channel.bindQueue("orders.email.dlq", "orders.dlx", "orders.email");

await channel.assertQueue("orders.email", {
  durable: true,
  arguments: {
    "x-queue-type": "quorum",
    "x-dead-letter-exchange": "orders.dlx",
    "x-dead-letter-routing-key": "orders.email",
  },
});
```

`prefetch` caps unacknowledged messages per consumer and is the main backpressure control. Without it, RabbitMQ can push far more work than the process can handle. Acknowledge only after the side effect completes. `nack` with requeue false sends the message to the configured dead-letter exchange; requeue true can create a hot loop if the failure is deterministic.

Use quorum queues for durability and replicated storage. Classic mirrored queues are legacy. For delayed retries, use a TTL queue with a dead-letter exchange back to the work queue, or the delayed message exchange plugin. For priorities, declare a priority queue and set message priority, but do not rely on strict global ordering when multiple consumers run.

## Kafka versus RabbitMQ

| Requirement | Prefer Kafka | Prefer RabbitMQ |
| --- | --- | --- |
| Event history and replay | Yes | No |
| High-throughput append stream | Yes | Possible, but not the primary fit |
| Complex routing by header or pattern | Limited | Yes, exchanges and bindings |
| Per-message TTL, priority, or delay | No native support | Yes |
| Task queue with worker acknowledgements | Possible | Natural fit |
| Analytics and stream processing | Yes | Not the primary fit |
| Ordering per aggregate | Yes, by key and partition | Per queue, with concurrency care |
| Very large retention | Yes, with tiered storage | Not typical |
| Request-response RPC | Possible with reply topics | Possible with reply queues |

Many systems use both: Kafka for durable domain events and analytics, RabbitMQ for task routing, scheduled retries, and provider callbacks. The operational cost of two brokers is real, so choose one when the workload does not justify both.

## Operations and failure handling

Kafka operations are mostly about replication health, partition distribution, and consumer lag. RabbitMQ operations are mostly about queue depth, unacknowledged messages, quorum health, and memory or disk alarms.

```bash tab="Create and inspect topics" group="ops" groupTitle="Kafka operations"
kafka-topics.sh --bootstrap-server kafka-1:9092 \
  --create --topic orders.events.v1 \
  --partitions 12 --replication-factor 3 \
  --config min.insync.replicas=2 \
  --config retention.ms=604800000

kafka-topics.sh --bootstrap-server kafka-1:9092 \
  --describe --topic orders.events.v1
```

```bash tab="Consumer groups and lag" group="ops"
kafka-consumer-groups.sh --bootstrap-server kafka-1:9092 \
  --describe --group orders-workers

kafka-consumer-groups.sh --bootstrap-server kafka-1:9092 \
  --list

# Reset only after stopping the group and accepting replay side effects.
kafka-consumer-groups.sh --bootstrap-server kafka-1:9092 \
  --reset-offsets --to-earliest \
  --group orders-workers --topic orders.events.v1 --execute
```

```bash tab="Reassign partitions" group="ops"
kafka-reassign-partitions.sh --bootstrap-server kafka-1:9092 \
  --reassignment-json-file reassignment.json --execute

kafka-reassign-partitions.sh --bootstrap-server kafka-1:9092 \
  --reassignment-json-file reassignment.json --verify
```

A broker restart is safe when the remaining replicas hold the committed log and the ISR stays above `min.insync.replicas`. An unclean leader election can promote a replica that was not fully caught up, losing records; prefer availability only if you explicitly accept that loss. Rack awareness spreads replicas across failure domains. Rolling upgrades should restart one broker at a time and wait for the ISR to recover before moving on.

Consumer lag is the difference between the latest produced offset and the committed consumer offset. Rising lag with healthy consumers usually means the consumer is slower than the producer; falling throughput with low lag means the producer or partition distribution is the bottleneck. A single hot partition can leave one consumer saturated while others idle.

For RabbitMQ, watch ready, unacknowledged, and total queue depth. A queue that grows without bound is either under-provisioned or has failing consumers. Disk and memory alarms block publishers, which is safer than crashing the broker but still an outage. Quorum queues trade throughput and disk for durability and automatic failover.

## Observability

Kafka and RabbitMQ fail in different ways, so the alerts differ. Kafka alerts on replication and lag; RabbitMQ alerts on queue depth and resource alarms.

| Signal | System | Meaning |
| --- | --- | --- |
| Consumer lag | Kafka | Consumer group is behind the log head |
| `UnderReplicatedPartitions` | Kafka | A replica is not caught up; failover safety is reduced |
| `OfflinePartitionsCount` | Kafka | A partition has no leader and cannot serve traffic |
| `UnderMinIsrPartitionCount` | Kafka | Writes may be rejected by `min.insync.replicas` |
| ISR shrink and expand rate | Kafka | Replication instability or broker pressure |
| Produce and fetch p99 latency | Kafka | Broker, disk, or network saturation |
| Disk usage and page cache | Kafka | Retention is outgrowing the hardware |
| Active controller count | Kafka | Split-brain or controller election trouble |
| Queue depth and ready messages | RabbitMQ | Producers are outpacing consumers |
| Unacknowledged messages | RabbitMQ | Consumers are slow or stuck |
| Redelivery rate | RabbitMQ | Retries and poison messages |
| Memory and disk alarms | RabbitMQ | Broker is blocking publishers |
| Connection and channel churn | RabbitMQ | Client leaks or network instability |

Emit structured logs with the topic, partition, offset, consumer group, event id, and trace id. Correlate producer, consumer, and database logs with the same event id. Track end-to-end processing latency, not only broker latency, because most incidents are in the consumer or a downstream dependency.

## Bottlenecks

- **Hot partition.** One key or tenant dominates a partition; the consumer for that partition saturates while others idle.
- **Too few partitions.** Consumer parallelism is capped; adding consumers does not increase throughput.
- **Too many partitions.** Rebalances, metadata, and end-to-end latency grow; broker resources are wasted.
- **Rebalance storms.** A deploy, long processing, or missed heartbeats repeatedly revoke and reassign partitions.
- **Large messages.** Big records consume network, page cache, and consumer memory; store a pointer instead.
- **Slow consumer side effects.** A synchronous email provider or PDF renderer limits throughput more than Kafka does.
- **Disk and page-cache pressure.** Retention, compaction, and replication compete for I/O.
- **Network replication.** Cross-zone or cross-region replication adds latency and cost.
- **RabbitMQ queue depth.** Unbounded queues hide a slow consumer until memory or disk alarms fire.
- **RabbitMQ prefetch.** Too high causes memory spikes; too low leaves consumers idle.
- **Acknowledgement loops.** `nack` with requeue on a deterministic failure redelivers forever.
- **Producer batching.** Tiny batches and synchronous sends waste throughput; huge batches increase latency.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Kafka event log | Replay, retention, high throughput | Operational complexity and partition design |
| RabbitMQ task queue | Flexible routing, ack, delay, priority | Less natural for replay and long retention |
| `acks=all` | Strong producer durability | Higher latency and write unavailability when ISR is low |
| Idempotent producer | Retries without duplicates | Slightly more broker state |
| At-least-once consumer | Simple and safe with idempotency | Duplicates must be handled |
| Exactly-once Kafka transaction | Atomic read-process-write inside Kafka | External side effects still need idempotency |
| Outbox | No dual-write gap | Extra table, relay, and cleanup |
| More partitions | More parallelism | More rebalances and metadata |
| Log compaction | Latest state per key | Replay semantics change; tombstones are required |
| Quorum queue | Durable and replicated | More disk and commit latency |
| One broker system | Less operational surface | May not fit both event and task workloads |

## Common mistakes

- Using a null key for events that must stay ordered per order.
- Setting `acks=1` or `acks=0` for payment or inventory events.
- Committing offsets before the side effect completes.
- Writing an event handler that is not idempotent.
- Dual-writing the database and Kafka without an outbox or CDC.
- Increasing partition count without realizing key-to-partition mapping changes.
- Setting `max.poll.interval.ms` too low for the real processing time.
- Restarting every consumer at once and causing a rebalance storm.
- Producing multi-megabyte payloads into Kafka.
- Using Kafka as a database with unbounded retention.
- Sending every failure to a DLQ that no one monitors or replays.
- Using RabbitMQ `nack` with requeue on a deterministic failure.
- Running RabbitMQ without prefetch or a dead-letter policy.
- Treating quorum queues as a backup instead of replication.
- Exposing brokers without TLS, authentication, and authorization.

## Metrics to watch

- Consumer lag by group, topic, and partition.
- Under-replicated, offline, and under-min-ISR partitions.
- ISR shrink/expand rate and active controller count.
- Produce/fetch p99 latency, request queue time, and network throughput.
- Broker disk usage, page-cache hit ratio, and log segment count.
- Producer retry rate, record error rate, and batch size.
- Consumer processing latency, rebalance count, and commit failures.
- RabbitMQ ready, unacknowledged, and total messages per queue.
- RabbitMQ publish, deliver, ack, and redelivery rates.
- RabbitMQ memory, disk, file-descriptor, and connection alarms.
- End-to-end event latency from producer to side effect.

## Key takeaways

- Kafka is a replayable partitioned log; RabbitMQ is a routing and task queue. Choose by delivery and replay needs.
- Ordering is per partition. Key by aggregate id and plan the partition count before production.
- Use `replication.factor=3`, `min.insync.replicas=2`, and `acks=all` for critical events.
- Producer idempotence prevents retry duplicates; consumer idempotence and the outbox prevent end-to-end duplicates.
- Commit offsets after the side effect, not before, and send exhausted records to a monitored DLQ.
- Consumer lag, ISR health, and RabbitMQ queue depth are the first operational signals.
- Kafka transactions do not make an external email or payment provider exactly-once.

## Next

Read [Microservices, events, and resilience](/topics/microservices-and-events) for sagas and service boundaries, then [Redis in production](/topics/redis) for the cache and coordination layer. Continue with [Docker in production](/topics/docker) for packaging these services.
