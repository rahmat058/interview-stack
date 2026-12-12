---
title: Design WhatsApp
summary: 500M live sockets and 100B messages a day — gateway fleets and routing tables, per-conversation sequencing that beats wall clocks, watermark receipts, offline catch-up, end-to-end encryption's effect on what the server can store, and the metrics that show delivery is actually working.
difficulty: advanced
topic: design-whatsapp
catalogTracks: [backend-system-design]
tags: [system-design, hld, whatsapp, messaging, websockets, presence, postgresql, mongodb, e2e-encryption, delivery-receipts]
objectives:
  - Keep hundreds of millions of persistent connections alive across a gateway fleet
  - Deliver messages reliably with per-conversation ordering, receipts, and offline catch-up
  - Model conversations, messages, and watermarks in PostgreSQL and MongoDB
  - Explain end-to-end encryption and group fan-out costs honestly
  - Diagnose gateway, sequencer, and receipt bottlenecks from metrics
---

## Overview

WhatsApp is a real-time messaging system with persistent connections, delivery and read receipts, presence, offline delivery, and end-to-end encryption. The dominant challenge is connection fan-out and reliable per-conversation ordering.

The scenario: 00:00 on New Year's Eve. Roughly 500 million sockets are open at once, and the send rate triples for about ninety seconds — a few million messages per second, most of them the same text. Around 2 billion users are registered, the platform carries something like 100 billion messages a day, and a single group can have 1,024 members. Nearly all of that traffic is tiny: a few hundred bytes of ciphertext, a timestamp, and an id.

Two properties make this system different from a normal API. First, state is per connection: a user is reachable only through the gateway node holding their socket, so every delivery needs a routing lookup. Second, ordering matters per conversation and nowhere else — messages must appear in the same order for every participant, and clients cannot be trusted to provide that order with their own clocks. Everything interesting in the design derives from those two facts.

> [!INFO]
> The server is a router, not a reader. With end-to-end encryption the payload is opaque, so the entire server-side design is about ids, sequences, receipts, and routing. Any feature that needs to read message content — search, spam filtering, summarization — must run on the client or be explicitly scoped out of the product promise.

## What this design does — and what it does not do

| This design does | Why it belongs here |
| --- | --- |
| Hold hundreds of millions of persistent sockets | One connection per device, long-lived, low overhead per message |
| Route a message to the exact gateway holding the recipient | A routing table keyed by user and device |
| Assign a per-conversation sequence number | A total order that clients can sort by, independent of clocks |
| Make client retries idempotent | A unique `(conversation, sender, clientId)` constraint |
| Track delivered and read state cheaply | Watermarks per member, plus per-message receipts where needed |
| Queue messages for offline devices | Catch-up by sequence on reconnect, capped by retention |
| Fan out group messages once | Write once per conversation, route to online members |
| Keep ciphertext only | The server never holds plaintext or decryption keys |

| This design does not do by itself | Where it belongs |
| --- | --- |
| Read or moderate message content | Client-side reporting, metadata heuristics, or a policy change |
| Server-side search over message history | Client-side index; the server has ciphertext |
| Backup of E2E message history to the cloud | Encrypted backups with client-held keys |
| Multi-device key management | The Signal-style session layer, per device |
| Voice and video calls | A separate WebRTC and media relay path |
| Spam and abuse detection | Metadata and graph analysis, not content |
| Guaranteed delivery to a device that never returns | Push notification plus the platform's own retry reality |

> [!WARNING]
> Do not put presence heartbeats on the database. At 500M connections a 30-second heartbeat is ~17M writes per second, which no relational primary will absorb. Presence belongs in memory with a TTL, persisted only as a debounced last-seen value — and even that write should be sampled, not per event.

## Requirements

- One-to-one and group messaging.
- Delivery and read receipts.
- Online presence and last-seen.
- Offline message delivery.
- Media attachments.
- End-to-end encryption.
- Message ordering within a conversation.
- Multiple devices per user, each with its own session and cursor.
- No duplicate message on a client retry after a timeout.

## Capacity estimates

| Metric | Estimate | Consequence |
| --- | --- | --- |
| Users | 2B | Global sharding and regions |
| Concurrent connections | 500M+ | WebSocket gateway fleet |
| Messages | 100B/day | Partitioned storage |
| Group size | Up to 1024 | Fan-out cost per message |
| Delivery latency | p99 < 500 ms online | Efficient routing table |

Derived limits that shape the fleet:

- **Message rate.** 100B messages/day averages ~1.16M/s, with bursts several times higher at midnight events. The write path must be horizontally partitioned by conversation from day one.
- **Gateway count.** A well-tuned gateway node holds on the order of 100k–500k sockets, bounded by memory and file descriptors, not CPU. 500M connections is therefore a fleet of thousands of nodes, spread across regions so a client connects to the nearest one.
- **Storage.** 100B messages at a few hundred bytes each is tens of terabytes per day of ciphertext. Retention is a product decision: long retention means tiered storage, and short retention changes the offline catch-up guarantees.
- **Routing lookups.** One lookup per delivered message, so at 1M messages/s the routing table takes a few million reads per second. That is a memory-resident, sharded key-value read, not a database query.
- **Receipts.** Per-message, per-member receipts for a 1,024-member group would be 1,024 rows per message. A read watermark per member turns it into one row update per member reading, which is why watermarks exist.

## API design

There is almost no REST surface in this design. The primary interface is the WebSocket upgrade followed by a typed envelope in both directions; media upload and download use separate HTTP endpoints backed by object storage.

```http title="WebSocket upgrade and message envelope"
GET /ws HTTP/1.1
Upgrade: websocket
Authorization: Bearer <token>

{ "type": "message.send", "clientId": "c_1", "conversationId": "conv_1", "ciphertext": "...", "sentAt": 1760000000 }
{ "type": "message.ack", "clientId": "c_1", "messageId": "m_1", "status": "delivered" }
{ "type": "receipt.read", "conversationId": "conv_1", "messageIds": ["m_1"] }
```

| Envelope | Direction | Server behavior |
| --- | --- | --- |
| `message.send` | Client to server | Dedupe on `clientId`, assign sequence, persist, route |
| `message.ack` | Both directions | Update delivered watermark; ack the sender when the server persists |
| `receipt.read` | Client to server | Advance the member's read watermark, notify the sender |
| `presence.subscribe` | Client to server | Register interest in a contact's presence |
| `message.deliver` | Server to client | Always carries `sequence`, so the client can sort and detect gaps |

Three protocol rules matter more than the framing. Clients must be able to **resume**: on reconnect they send their last acknowledged sequence per conversation. Sends must be **idempotent**: the `clientId` is the client's promise that a retry is the same message. And delivery is **at-least-once**: the client deduplicates by `messageId`, because a device can receive the same message twice after a reconnect race.

## Data model

PostgreSQL holds conversations, membership, and the message log, because ordering and idempotency are constraints. MongoDB holds long-tail history and presence snapshots where the access pattern is document-shaped and the volume is elastic.

```sql tab="PostgreSQL" group="wa-model" groupTitle="Ordered message log versus document history"
CREATE TABLE conversations (
  id          UUID PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('direct', 'group')),
  last_sequence BIGINT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE conversation_members (
  conversation_id UUID NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  user_id         UUID NOT NULL,
  joined_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Watermarks compress receipts: "read up to sequence N" instead of one
  -- row per message per member.
  delivered_up_to  BIGINT NOT NULL DEFAULT 0,
  read_up_to       BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE messages (
  id              UUID PRIMARY KEY,
  conversation_id UUID NOT NULL,
  sender_id       UUID NOT NULL,
  client_id       TEXT NOT NULL,
  sequence        BIGINT NOT NULL,
  ciphertext      BYTEA NOT NULL,
  sent_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, sender_id, client_id),
  UNIQUE (conversation_id, sequence)
) PARTITION BY HASH (conversation_id);

CREATE TABLE receipts (
  message_id UUID NOT NULL,
  user_id    UUID NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('delivered', 'read')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);

-- Catch-up reads one conversation in sequence order, which is the partition
-- key plus the sequence. Local indexes on each partition keep this cheap.
CREATE INDEX messages_conversation_sequence_idx
  ON messages (conversation_id, sequence);
```

```ts tab="MongoDB" group="wa-model"
import { Schema, model } from "mongoose";

const MessageSchema = new Schema(
  {
    conversationId: { type: String, required: true, index: true },
    messageId: { type: String, required: true, unique: true },
    senderId: { type: String, required: true },
    sequence: { type: Number, required: true },
    ciphertext: { type: String, required: true },
    mediaKey: String,
    sentAt: { type: Date, default: Date.now },
  },
  { collection: "messages" }
);

MessageSchema.index({ conversationId: 1, sequence: -1 });

// Devices each keep their own catch-up cursor. A user with a phone and a
// tablet reconnects twice and may be at two different sequences.
const DeviceCursorSchema = new Schema({
  userId: { type: String, required: true },
  deviceId: { type: String, required: true },
  conversationId: { type: String, required: true },
  lastSequence: { type: Number, default: 0 },
  updatedAt: { type: Date, default: Date.now },
});
DeviceCursorSchema.index({ userId: 1, conversationId: 1, deviceId: 1 }, { unique: true });

const PresenceSchema = new Schema({
  userId: { type: String, required: true, unique: true },
  status: { type: String, enum: ["online", "offline"], default: "offline" },
  lastSeenAt: Date,
  connectionId: String,
});

export const Message = model("Message", MessageSchema);
export const DeviceCursor = model("DeviceCursor", DeviceCursorSchema);
export const Presence = model("Presence", PresenceSchema);
```

MongoDB can store message history and presence snapshots. Keep the conversation membership and real-time routing state in a fast shared store. Presence documents here are a *snapshot* refreshed periodically; the authoritative live state is the Redis key with a TTL, because a database row cannot express "this socket is still open".

The unique `(conversation_id, sender_id, client_id)` constraint makes client retries idempotent. The sequence gives a per-conversation order. Hash partitioning by `conversation_id` colocates a conversation's messages on one partition, which is what makes an ordered range read a single-partition scan instead of a scatter-gather.

The `receipts` table is deliberately kept even though watermarks exist. Watermarks drive unread counts and the double-tick UI; per-message receipt rows are for auditing, small groups, and disputes. In a 1,024-member group, do not write per-message receipt rows for everyone — the watermark is the answer.

## Architecture

```mermaid title="WhatsApp architecture"
flowchart TD
  Client[Client] --> LB[Regional load balancer]
  LB --> Gateway[WebSocket gateways]
  Gateway --> Presence[(Redis presence and routing)]
  Gateway --> MessageSvc[Message service]
  MessageSvc --> DB[(PostgreSQL messages and receipts)]
  MessageSvc --> History[(MongoDB history)]
  MessageSvc --> Queue[Delivery queue]
  Queue --> Push[Push notifications]
  Gateway --> Media[(Object storage)]
```

The gateway tier is connection-dominant and nearly stateless: it authenticates, terminates the socket, and forwards envelopes. The message tier owns sequencing and persistence and is the only writer to the message log. The routing tier is a sharded in-memory map from user and device to gateway node, with a TTL, which is the only piece of state that must be globally readable.

```mermaid title="Routing a message to a live socket"
flowchart TD
  Sender[Sender device] -->|message.send| GW1[Gateway node A]
  GW1 --> MSG[Message service]
  MSG --> SEQ[Conversation sequencer]
  SEQ --> DB[(PostgreSQL messages)]
  MSG --> BUS[Delivery bus]
  BUS --> GW2[Recipient gateway]
  GW2 --> R[Recipient device]
  MSG --> Offline[Offline queue and push]
  BUS --> Receipts[Receipt watermark update]
```

## Delivery flow

```mermaid title="Send, deliver, and read"
sequenceDiagram
  participant A as Sender
  participant G as Gateway
  participant M as Message service
  participant S as Message store
  participant R as Recipient
  A->>G: message.send with clientId
  G->>M: validate and assign sequence
  M->>S: persist message
  S-->>M: stored
  M->>G: route to recipient connection
  G->>R: message.deliver
  R-->>G: message.ack delivered
  G->>M: update receipt
  M->>A: receipt delivered
```

Note what the sender's acknowledgement means. It fires when the server has persisted the message, not when the recipient has seen it — that is the single tick. The double tick means the recipient device acked delivery, and the blue tick means the recipient's read watermark passed the message's sequence. Conflating those three states is a product bug that looks like a server bug.

## Ordering, offline delivery, and encryption

- **Ordering** — assign a per-conversation sequence in a single writer or through a partition owner. Clients sort by sequence, not client clocks.
- **Offline delivery** — store undelivered messages and push a notification. On reconnect, the client fetches messages after its last acknowledged sequence.
- **Encryption** — messages are encrypted end to end. The server routes ciphertext and cannot read content. Group messaging uses per-group keys distributed to members.
- **Group fan-out** — send once to the conversation, then route to online members and store for offline members. Avoid writing one copy per member for large groups.
- **Presence** — keep online state in Redis with TTL heartbeats; persist last-seen periodically.

A few consequences worth spelling out:

- **The sequencer is the serialization point.** One conversation has one writer for its sequence, otherwise two messages can be assigned the same number or appear out of order. That is acceptable because conversations are independent: the sequencer shards by `conversation_id`, so the bottleneck is one hot conversation, not the platform.
- **Encryption is per device, not per user.** Each device has its own session keys, so a group message is really N encrypted payloads for N devices — a point that matters for the 1,024-member case. The server stores one row per conversation message and delivers per device, which is exactly where the "fan-out once" rule saves you.
- **Sender keys make large groups tractable.** A group sender key lets the sender encrypt once for the group instead of once per member, at the cost of rekeying when membership changes.
- **Offline is the default state.** Design the online path as an optimization over a store-and-forward system, not the other way round. Every delivery is a store plus a best-effort push.

```mermaid title="Reconnect and catch up"
sequenceDiagram
  participant C as Client
  participant G as Gateway
  participant P as Presence store
  participant M as Message service
  participant S as Message store
  C->>G: connect with deviceId and lastSequence
  G->>P: register presence with TTL
  G->>M: subscribe to conversation updates
  M->>S: fetch messages after lastSequence
  S-->>M: backlog page
  M-->>G: backlog in sequence order
  G-->>C: messages in sequence order
  C->>G: ack up to sequence N
  G->>P: update delivered watermark
```

## Implementation

```ts tab="Express gateway" group="wa-gateway" groupTitle="A gateway socket in both frameworks"
// One socket per device. The gateway owns no message state: it authenticates,
// tracks the connection, and forwards envelopes.
const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", async (socket, request) => {
  const { userId, deviceId } = await verifyToken(request);
  const connectionId = crypto.randomUUID();

  // Routing entry with a TTL. If this node dies, the entry expires and
  // senders fall back to store-and-forward instead of hanging.
  await redis
    .multi()
    .hset(`wa:conn:${userId}`, deviceId, JSON.stringify({ node, connectionId }))
    .set(`wa:presence:${userId}`, node, "EX", 60)
    .exec();

  socket.on("message", async (raw) => {
    const envelope = JSON.parse(raw.toString());

    if (envelope.type === "message.send") {
      // The gateway does not assign sequence or write to the database;
      // it forwards to the message service, which owns both.
      const stored = await messageService.send({ userId, deviceId, envelope });
      socket.send(JSON.stringify({ type: "message.serverAck", ...stored }));
      return;
    }

    if (envelope.type === "receipt.read") {
      await messageService.advanceRead(userId, envelope);
    }
  });

  socket.on("close", async () => {
    // Only clear the routing entry if it still points at this connection:
    // the user may already have reconnected elsewhere.
    await clearIfCurrent(userId, deviceId, connectionId);
  });
});
```

```ts tab="NestJS gateway" group="wa-gateway"
@WebSocketGateway({ path: "/ws", transports: ["websocket"] })
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  constructor(
    private readonly routing: RoutingService,
    private readonly messages: MessageService
  ) {}

  async handleConnection(client: Socket) {
    const { userId, deviceId } = await this.routing.authenticate(client);
    const connectionId = randomUUID();

    await this.routing.register({ userId, deviceId, node: NODE_ID, connectionId });
    client.data = { userId, deviceId, connectionId };

    // Reconnect is the normal case, not the exception: resume from the
    // client's cursor before accepting new sends.
    const cursors = client.handshake.query.cursors;
    if (cursors) {
      await this.messages.flushBacklog(client, JSON.parse(String(cursors)));
    }
  }

  @SubscribeMessage("message.send")
  async onSend(@ConnectedSocket() client: Socket, @MessageBody() envelope: Envelope) {
    const stored = await this.messages.send({
      userId: client.data.userId,
      deviceId: client.data.deviceId,
      envelope,
    });
    client.emit("message.serverAck", stored);
  }

  async handleDisconnect(client: Socket) {
    await this.routing.clearIfCurrent(client.data);
  }
}
```

```sql tab="Sequence assign" group="wa-delivery" groupTitle="Sequencing, receipts, and catch-up"
-- One transaction: bump the conversation's counter, then insert the message
-- with the number it returned. The row lock serializes only this conversation.
BEGIN;

UPDATE conversations
   SET last_sequence = last_sequence + 1
 WHERE id = $1
RETURNING last_sequence;

-- $1 conversation, $2 message id, $3 sender, $4 clientId,
-- $5 last_sequence, $6 ciphertext
INSERT INTO messages (id, conversation_id, sender_id, client_id, sequence, ciphertext)
VALUES ($2, $1, $3, $4, $5, $6)
ON CONFLICT (conversation_id, sender_id, client_id) DO NOTHING
RETURNING id, sequence, sent_at;

COMMIT;

-- A retry that conflicts returns no row: read the original and re-ack it
-- instead of assigning a second sequence.
SELECT id, sequence, sent_at
  FROM messages
 WHERE conversation_id = $1 AND sender_id = $3 AND client_id = $4;
```

```sql tab="Receipt watermark" group="wa-delivery"
-- Advance monotonically: GREATEST makes a late or duplicated receipt a no-op,
-- and one row update covers thousands of messages.
UPDATE conversation_members
   SET read_up_to = GREATEST(read_up_to, $3),
       delivered_up_to = GREATEST(delivered_up_to, $3)
 WHERE conversation_id = $1 AND user_id = $2
RETURNING read_up_to;

-- Catch-up for one device: bounded page, ordered by the conversation
-- sequence, never by a timestamp the client supplied.
SELECT id, sequence, sender_id, ciphertext, sent_at
  FROM messages
 WHERE conversation_id = $1
   AND sequence > $2
 ORDER BY sequence
 LIMIT 200;
```

```ts tab="Group delivery" group="wa-delivery"
// Write once per conversation, then route. Group size changes the fan-out
// fan, not the number of stored rows.
export async function deliverGroupMessage(message: StoredMessage) {
  const members = await membersOf(message.conversationId);

  for (const chunk of chunks(members, 500)) {
    const routes = await redis.hmget(
      ...chunk.map((member) => `wa:conn:${member.userId}`)
    );

    const online = chunk.filter((_, index) => routes[index]);

    // Push to sockets; the gateway drops the message if the device is gone,
    // and the offline path takes over. Never block on a slow socket.
    await bus.publish("wa.deliver", { message, targets: online.map((m) => m.userId) });

    const offline = chunk
      .filter((_, index) => !routes[index])
      .map((member) => member.userId);

    if (offline.length) {
      // No per-member message copy: the cursor already points at the gap.
      await push.send(offline, { conversationId: message.conversationId });
    }
  }
}
```

The pattern to remember is that every delivery is described by a number, not a copy. The conversation owns `last_sequence`, each message owns one `sequence`, and each member owns two watermarks. That is enough to render ticks, unread counts, and offline catch-up without ever duplicating a message body.

## Production notes

- **Drain gateways, do not cut them.** On deploy, stop accepting new connections, let clients reconnect elsewhere, and keep the node alive until in-flight envelopes are acknowledged. Reconnect storms are the main deployment risk.
- **Set socket limits explicitly.** File descriptors, `ulimit`, kernel socket buffers, and per-node connection caps all need tuning together; the failure is a slow memory climb plus refused connections, not a clean error.
- **Keep the routing table TTL short and refreshed by traffic.** A stale entry means a message is routed to a dead node and lost; the sender's retry with the same `clientId` makes the recovery safe.
- **Cap offline backlog per device.** Retention limits and per-conversation message caps are product decisions that also bound the catch-up query cost on reconnect.
- **Sample last-seen writes.** Debounce and sample; a strict "last seen at every disconnect" guarantee is a write amplifier.
- **Rotate and version keys carefully.** A key rotation that arrives before a client is reachable creates a message the recipient cannot decrypt; keep the previous key available until every device has acknowledged the new one.
- **Test with a thundering-herd reconnect.** Kill a gateway node under load and watch recovery time; that is the real availability number for this system.
- **Reconcile unread counts.** Watermarks can drift after a client bug; a periodic repair job is cheaper than arguing with users about badges.

## Bottlenecks

| Bottleneck | How you recognize it | Mitigation |
| --- | --- | --- |
| Connection fan-out | Gateway memory and fd pressure, reconnect storms | Regional gateway fleet and routing table |
| Group messages | Send latency grows with group size | Write once per conversation, route to members |
| Offline backlog | Catch-up queries slow on reconnect | Sequence-based catch-up and retention limits |
| Receipt volume | Receipt writes dominating the write path | Batch receipts and aggregate updates |
| Presence churn | Redis CPU and eviction from heartbeat keys | Heartbeat TTL and debounced last-seen writes |
| Hot conversation | One partition's lock wait rising | Accept it or shard large groups into sub-channels |
| Delivery queue lag | Time from persist to deliver rising | Scale delivery workers, per-region queues |
| Push provider limits | Notification failures during a burst | Queue with backoff, aggregate notifications |

The hot conversation is the bottleneck unique to this design. A 1,024-member group where everyone types at once serializes on one `last_sequence` row; the fix is not "more servers", it is acknowledging the limit, keeping the transaction tiny, and letting large broadcast-style groups move to a channel model with independent ordering.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| WebSocket | Low-latency bidirectional | Connection management |
| PostgreSQL ordering | Strong per-conversation order | Partition ownership |
| MongoDB history | Flexible and scalable | Eventual indexing |
| E2E encryption | Privacy | Key management and no server search |
| Push notifications | Reaches offline users | Platform dependency |
| Watermark receipts | One row instead of millions | Less per-message precision for big groups |
| Per-conversation sequencer | Simple, exact ordering | Serialization on one hot conversation |
| Long retention | Better catch-up and history | Storage growth and slower archives |
| At-least-once delivery | Never silently loses a message | Clients must deduplicate |

## Common mistakes

- Writing one message copy per group member.
- Relying on client timestamps for ordering.
- Losing messages when a recipient reconnects.
- Storing plaintext when the product promises E2E encryption.
- Letting presence heartbeats write to the database on every ping.
- Assigning a sequence number outside the transaction that inserts the message, so a crash can create a gap or a duplicate order.
- Acknowledging the sender before the message is durable, then losing it on a failover.
- Clearing a routing entry on disconnect without checking that it still points at this connection.
- Sending per-message receipts in a 1,024-member group instead of advancing a watermark.
- Treating "delivered" and "read" as the same state, so blue ticks appear for messages never opened.
- Assuming a reconnect means a fresh client: without the per-device cursor, every reconnect re-downloads the conversation.

## Metrics to watch

- Connections: active sockets per node, connection churn per minute, reconnect storm size, and handshake failures.
- Ingest: messages/s by region, `message.send` p50/p99, dedupe hits on `clientId`, and sequence conflicts.
- Delivery: persist-to-deliver p50/p99, delivery queue depth and lag, and drop rate at the gateway.
- Offline: push send rate and failure rate, backlog page size on reconnect, and catch-up p99.
- Receipts: watermark updates/s, receipt lag, and read-state repair counts.
- Presence: keys with expiring TTLs, Redis memory from presence, and last-seen write rate.
- Integrity: duplicate messages per client, sequence gaps per conversation which should be zero, and decrypt failures reported by clients.
- Storage: message bytes per day, partition skew, and retention/archival job duration.

## Key takeaways

- Persistent connections require regional gateways and a routing table.
- Ordering comes from a per-conversation sequence, not wall clocks.
- Idempotent sends and offline catch-up make delivery reliable.
- E2E encryption changes what the server can store and query.
- Model delivery state as numbers — sequence and watermarks — instead of copies.
- Reconnect is the normal path, so treat gateways as disposable and cursors as durable.

## Next

Read [Design an elevator system](/topics/design-an-elevator-system) for the LLD side of system design.
