---
title: Design a vending machine
summary: State machine, inventory and coin handling, payment and change, and Express plus NestJS implementations with PostgreSQL and MongoDB.
difficulty: advanced
topic: design-a-vending-machine
catalogTracks: [backend-system-design]
tags: [system-design, lld, vending-machine, state-machine, express, nestjs, postgresql, mongodb]
objectives:
  - Model the vending machine as an explicit state machine
  - Handle inventory, payment, and change atomically
  - Expose operations in Express and NestJS
  - Persist products and transactions
---

## Overview

A vending machine accepts money, lets the user select a product, dispenses it, and returns change. The interesting part is the state machine and the invariant that inventory, payment, and change stay consistent.

## Requirements

- Display products and prices.
- Accept coins and bills.
- Select a product and validate stock and funds.
- Dispense and return change.
- Cancel and refund before dispensing.
- Restock and collect cash.
- Handle exact-change and out-of-stock cases.

## State machine

```mermaid title="Vending machine states"
stateDiagram-v2
  [*] --> Idle
  Idle --> Collecting: insert money
  Collecting --> Collecting: insert more
  Collecting --> Dispensing: select product
  Collecting --> Idle: cancel and refund
  Dispensing --> Idle: product dispensed and change returned
  Dispensing --> Error: jam or cash failure
  Error --> Maintenance: operator clears
  Maintenance --> Idle: restocked
```

## Core entities

```mermaid title="Vending machine model"
classDiagram
  class Machine {
    +id
    +state
    +balanceMinor
    +insertMoney(amount)
    +selectProduct(sku)
    +cancel()
  }
  class Product {
    +sku
    +name
    +priceMinor
    +stock
  }
  class Transaction {
    +id
    +sku
    +insertedMinor
    +changeMinor
    +status
  }
  class CashInventory {
    +denominationMinor
    +count
  }
  Machine --> Product
  Machine --> Transaction
  Machine --> CashInventory
```

## Express implementation

```ts title="express/vending/vending.service.ts"
import { Pool } from "pg";

export class VendingService {
  constructor(private readonly db: Pool) {}

  async select(machineId: string, sku: string, insertedMinor: number) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const product = await client.query(
        `SELECT sku, price_minor, stock FROM products
          WHERE machine_id = $1 AND sku = $2 FOR UPDATE`,
        [machineId, sku]
      );
      const item = product.rows[0];
      if (!item) throw new Error("PRODUCT_NOT_FOUND");
      if (item.stock <= 0) throw new Error("OUT_OF_STOCK");
      if (insertedMinor < item.price_minor) throw new Error("INSUFFICIENT_FUNDS");

      const change = insertedMinor - item.price_minor;
      const cash = await client.query(
        `SELECT denomination_minor, count FROM cash_inventory
          WHERE machine_id = $1 ORDER BY denomination_minor DESC FOR UPDATE`,
        [machineId]
      );
      if (availableChange(cash.rows, change) < change) throw new Error("NO_CHANGE");

      await client.query(
        `UPDATE products SET stock = stock - 1 WHERE machine_id = $1 AND sku = $2`,
        [machineId, sku]
      );
      await this.dispenseChange(client, machineId, change);
      const tx = await client.query(
        `INSERT INTO transactions (machine_id, sku, inserted_minor, change_minor, status)
         VALUES ($1, $2, $3, $4, 'completed') RETURNING id`,
        [machineId, sku, insertedMinor, change]
      );
      await client.query("COMMIT");
      return { transactionId: tx.rows[0].id, changeMinor: change };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
```

## NestJS implementation

```ts title="nestjs/vending/vending.service.ts"
import { Inject, Injectable, BadRequestException } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../database/pg.provider";

@Injectable()
export class VendingService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async select(machineId: string, sku: string, insertedMinor: number) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `SELECT price_minor, stock FROM products
          WHERE machine_id = $1 AND sku = $2 FOR UPDATE`,
        [machineId, sku]
      );
      const item = rows[0];
      if (!item) throw new BadRequestException("PRODUCT_NOT_FOUND");
      if (item.stock <= 0) throw new BadRequestException("OUT_OF_STOCK");
      if (insertedMinor < item.price_minor) throw new BadRequestException("INSUFFICIENT_FUNDS");

      await client.query(
        `UPDATE products SET stock = stock - 1 WHERE machine_id = $1 AND sku = $2`,
        [machineId, sku]
      );
      await client.query("COMMIT");
      return { changeMinor: insertedMinor - item.price_minor };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
```

## PostgreSQL persistence

```sql title="postgres/vending.sql"
CREATE TABLE machines (
  id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name    TEXT NOT NULL,
  state   TEXT NOT NULL DEFAULT 'idle'
);

CREATE TABLE products (
  machine_id  UUID NOT NULL REFERENCES machines (id) ON DELETE CASCADE,
  sku         TEXT NOT NULL,
  name        TEXT NOT NULL,
  price_minor BIGINT NOT NULL CHECK (price_minor > 0),
  stock       INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  PRIMARY KEY (machine_id, sku)
);

CREATE TABLE cash_inventory (
  machine_id         UUID NOT NULL REFERENCES machines (id) ON DELETE CASCADE,
  denomination_minor BIGINT NOT NULL,
  count              INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (machine_id, denomination_minor)
);

CREATE TABLE transactions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id     UUID NOT NULL REFERENCES machines (id),
  sku            TEXT NOT NULL,
  inserted_minor BIGINT NOT NULL,
  change_minor   BIGINT NOT NULL,
  status         TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

## MongoDB persistence

```ts title="mongo/vending-event.model.ts"
import { Schema, model } from "mongoose";

const VendingEventSchema = new Schema(
  {
    machineId: { type: String, required: true, index: true },
    eventType: { type: String, required: true },
    sku: String,
    amountMinor: Number,
    payload: { type: Schema.Types.Mixed },
    occurredAt: { type: Date, default: Date.now },
  },
  { collection: "vending_events" }
);

export const VendingEvent = model("VendingEvent", VendingEventSchema);
```

Events capture inserts, selections, refunds, restocks, and failures. Product stock and cash remain authoritative in PostgreSQL.

## Concurrency and edge cases

- **Double selection** — lock the product row and subtract stock in the same transaction.
- **No change** — reject the sale before dispensing; never dispense without a change plan.
- **Cash inventory** — decrement denominations greedily and verify the plan before committing.
- **Cancellation** — refund the inserted balance and return to `Idle` without touching stock.
- **Jam** — mark the transaction failed, do not silently refund, and flag maintenance.

## Tests

- Selecting a product with exact funds dispenses and returns zero change.
- Insufficient funds leaves stock unchanged.
- Out-of-stock returns an error.
- No-change scenario rejects before dispensing.
- Cancel refunds the full inserted amount.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| DB transaction | Strong consistency | Lock contention |
| Greedy change | Simple | Can fail without planning |
| Event log | Audit and replay | Extra storage |
| In-memory machine | Fast | Lost on restart |

## Key takeaways

- The state machine is the contract; validate every transition.
- Inventory, cash, and change must commit together.
- Reject before dispensing when change is impossible.
- Keep an event log for audit and support.

## Next

Read [Design a movie ticket booking system](/topics/design-a-movie-ticket-booking-system) for a seat-level booking design.
