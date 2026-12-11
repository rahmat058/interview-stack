---
title: Design WhatsApp
summary: WebSocket gateways, presence, end-to-end encryption, delivery receipts, offline queues, group fan-out, and PostgreSQL plus MongoDB message models.
difficulty: advanced
topic: design-whatsapp
catalogTracks: [backend-system-design]
tags: [system-design, hld, whatsapp, messaging, websockets, presence, postgresql, mongodb]
objectives:
  - Keep millions of persistent connections alive
  - Deliver messages reliably with receipts and offline queues
  - Model conversations and messages in PostgreSQL and MongoDB
  - Explain end-to-end encryption and group fan-out costs
---

## Overview

WhatsApp is a real-time messaging system with persistent connections, delivery and read receipts, presence, offline delivery, and end-to-end encryption. The dominant challenge is connection fan-out and reliable per-conversation ordering.

## Requirements

- One-to-one and group messaging.
- Delivery and read receipts.
- Online presence and last-seen.
- Offline message delivery.
- Media attachments.
- End-to-end encryption.
- Message ordering within a conversation.

## Capacity estimates

| Metric | Estimate | Consequence |
| --- | --- | --- |
| Users | 2B | Global sharding and regions |
| Concurrent connections | 500M+ | WebSocket gateway fleet |
| Messages | 100B/day | Partitioned storage |
| Group size | Up to 1024 | Fan-out cost per message |
| Delivery latency | p99 < 500 ms online | Efficient routing table |

## Protocol

```http title="WebSocket upgrade and message envelope"
GET /ws HTTP/1.1
Upgrade: websocket
Authorization: Bearer <token>

{ "type": "message.send", "clientId": "c_1", "conversationId": "conv_1", "ciphertext": "...", "sentAt": 1760000000 }
{ "type": "message.ack", "clientId": "c_1", "messageId": "m_1", "status": "delivered" }
{ "type": "receipt.read", "conversationId": "conv_1", "messageIds": ["m_1"] }
```

## Data model

### PostgreSQL

```sql title="postgres/messaging.sql"
CREATE TABLE conversations (
  id          UUID PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('direct', 'group')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE conversation_members (
  conversation_id UUID NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  user_id         UUID NOT NULL,
  joined_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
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
```

The unique `(conversation_id, sender_id, client_id)` constraint makes client retries idempotent. The sequence gives a per-conversation order.

### MongoDB

```ts title="mongo/message.model.ts"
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

const PresenceSchema = new Schema({
  userId: { type: String, required: true, unique: true },
  status: { type: String, enum: ["online", "offline"], default: "offline" },
  lastSeenAt: Date,
  connectionId: String,
});

export const Message = model("Message", MessageSchema);
export const Presence = model("Presence", PresenceSchema);
```

MongoDB can store message history and presence snapshots. Keep the conversation membership and real-time routing state in a fast shared store.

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

## Ordering, offline delivery, and encryption

- **Ordering** — assign a per-conversation sequence in a single writer or through a partition owner. Clients sort by sequence, not client clocks.
- **Offline delivery** — store undelivered messages and push a notification. On reconnect, the client fetches messages after its last acknowledged sequence.
- **Encryption** — messages are encrypted end to end. The server routes ciphertext and cannot read content. Group messaging uses per-group keys distributed to members.
- **Group fan-out** — send once to the conversation, then route to online members and store for offline members. Avoid writing one copy per member for large groups.
- **Presence** — keep online state in Redis with TTL heartbeats; persist last-seen periodically.

## Bottlenecks and trade-offs

| Bottleneck | Mitigation |
| --- | --- |
| Connection fan-out | Regional gateway fleet and routing table |
| Group messages | Write once per conversation, route to members |
| Offline backlog | Sequence-based catch-up and retention limits |
| Receipt volume | Batch receipts and aggregate updates |
| Presence churn | Heartbeat TTL and debounced last-seen writes |

| Decision | Strength | Cost |
| --- | --- | --- |
| WebSocket | Low-latency bidirectional | Connection management |
| PostgreSQL ordering | Strong per-conversation order | Partition ownership |
| MongoDB history | Flexible and scalable | Eventual indexing |
| E2E encryption | Privacy | Key management and no server search |
| Push notifications | Reaches offline users | Platform dependency |

## Common mistakes

- Writing one message copy per group member.
- Relying on client timestamps for ordering.
- Losing messages when a recipient reconnects.
- Storing plaintext when the product promises E2E encryption.
- Letting presence heartbeats write to the database on every ping.

## Key takeaways

- Persistent connections require regional gateways and a routing table.
- Ordering comes from a per-conversation sequence, not wall clocks.
- Idempotent sends and offline catch-up make delivery reliable.
- E2E encryption changes what the server can store and query.

## Next

Read [Design an elevator system](/topics/design-an-elevator-system) for the LLD side of system design.
