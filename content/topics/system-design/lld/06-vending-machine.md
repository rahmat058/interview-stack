---
title: Design a vending machine
summary: A fleet of 4,000 connected vending machines — the sale state machine, inventory and coin handling, change planning, Postgres transactions and idempotent retries, Express plus NestJS implementations, and the metrics and reconciliation that catch a double dispense.
difficulty: advanced
topic: design-a-vending-machine
catalogTracks: [backend-system-design]
tags: [system-design, lld, vending-machine, state-machine, idempotency, change-making, express, nestjs, postgresql, mongodb]
objectives:
  - Model the machine as an explicit state machine and reject illegal transitions
  - Handle inventory, payment, and change in one atomic transaction
  - Plan change against a counted coin float instead of assuming unlimited coins
  - Make the dispense safe under retries, timeouts, and controller crashes
  - Decide what belongs in the machine controller and what belongs in the fleet API
---

## Overview

A vending machine accepts money, lets the user select a product, dispenses it, and returns change. The interesting part is the state machine and the invariant that inventory, payment, and change stay consistent.

The production example in this lesson is a snack and drinks operator running 4,000 machines across airport terminals, train stations, and hospital corridors. Each machine has a controller with a coin acceptor, a bill validator, a 4G modem, and a motorised spiral per slot. The controller calls a fleet API at `vending.fleet.example.com`; the API owns products, prices, cash float accounting, and the transaction ledger. About 1,200 machines transact in a busy hour, a sale is one product and three to six inserted coins, and the average ticket is 2.50 in minor units.

The goal is not throughput. A single machine does a handful of sales an hour. The goal is that money in equals product plus change out, every time, including when the 4G link drops mid-sale.

> [!WARNING]
> This design shipped once without idempotency. The controller had a 3-second HTTP timeout, and when the API took 3.4 seconds the controller retried `POST /machines/:id/sales`. The API treated the retry as a new sale, the machine dispensed twice for one payment, and the month-end reconciliation was short by 1,840 across 61 machines. Every write in this lesson is keyed by a client-supplied idempotency key for exactly that reason.

## What this design does — and what it does not do

| The design does | Why it belongs here |
| --- | --- |
| An explicit sale state machine | A controller, a refund, and a jam all need a legal next state |
| Product and price lookup per machine | Two machines on the same plan can price differently |
| Atomic stock, cash float, and ledger update | The three must commit or roll back together |
| Change planning against counted coins | The float is finite and skewed by customer payment habits |
| Idempotent sale submission | Retries, timeouts, and reconnects are normal on a 4G link |
| A refund path before dispensing | Cancel is a first-class transition, not an exception |
| Restock and cash-collection events | Operators need an auditable float and stock history |
| A per-machine error and jam state | Hardware fails; the machine must stop selling, not lie |

| The design does not do by itself | Use instead |
| --- | --- |
| Card and wallet payments | A PSP integration with its own authorisation and reversal flow |
| Telemetry ingestion for temperature, motors, and door sensors | A time-series store or an IoT platform |
| Route optimisation for restock drivers | A routing service fed by stock and float levels |
| Pricing experiments and promotions | A pricing service, with the machine as a read-only consumer |
| Physical cash security and safe drops | Operational policy and hardware |
| Exactly-once dispense over an unreliable link | A two-phase flow with hardware acknowledgement and reconciliation |
| Fraud detection on refund abuse | An abuse service fed by the ledger |
| Fleet firmware rollout | A device-management platform |

> [!INFO]
> The controller is a dumb terminal with a local balance. It must be able to finish a sale it already started while offline, so the API returns a dispense plan the controller can execute without another round trip. That single decision removes most of the distributed-transaction pain in this design.

## How it works

A sale moves through six phases, and each phase owns one question.

1. **Idle.** The machine advertises products and prices; nothing is reserved.
2. **Collecting.** Coins and bills are validated locally and added to a local balance. The API is not called on every coin, because a coin insert is a hardware event, not a business event.
3. **Selecting.** The controller posts one sale attempt with its idempotency key, the SKU, and the inserted amount. The API validates state, stock, funds, and the change plan in one transaction.
4. **Dispensing.** The controller receives a dispense plan and drives the spiral motor and the coin hopper. The product is physically gone at this point, which is why the API commits before the motor turns.
5. **Confirming.** The controller reports the hardware result. The API marks the ledger `dispensed`, or `jammed` with a refund decision.
6. **Reconciling.** Restock visits count cash in and out. The counted float is compared with the ledger's expected float.

Money is stored as integer minor units everywhere — coins, prices, and balances. A float is never used for money, and a `BIGINT` column prevents the rounding drift that shows up as a persistent one-cent discrepancy at reconciliation.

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
  Error --> Idle: remote reset after refund
```

Two properties of that diagram matter more than the drawing. Every transition is validated against the stored state, so a duplicate select from a retried HTTP call finds `Dispensing` and does nothing. And `Error` is terminal for sales until an operator clears it, which stops a machine from taking money it cannot deliver on.

```mermaid title="One sale across the fleet API and the controller"
sequenceDiagram
  participant C as Machine controller
  participant A as Fleet API
  participant P as PostgreSQL
  participant H as Dispense hardware
  C->>A: POST sale with idempotency key
  A->>P: BEGIN and lock product row
  A->>P: lock cash rows and plan change
  alt out of stock or no change plan
    A->>P: ROLLBACK
    A-->>C: 409 with reason
  else sale accepted
    A->>P: decrement stock and float and commit
    A-->>C: 201 with dispense plan
    C->>H: drive spiral and pay out coins
    H-->>C: hardware acknowledgement
    C->>A: POST sale result
    A->>P: mark dispensed or jammed
  end
```

## Requirements

- Display products and prices.
- Accept coins and bills.
- Select a product and validate stock and funds.
- Dispense and return change.
- Cancel and refund before dispensing.
- Restock and collect cash.
- Handle exact-change and out-of-stock cases.
- Reject an illegal state transition.
- Keep one payment to one dispense under retry.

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
    +idempotencyKey
  }
  class CashInventory {
    +denominationMinor
    +count
  }
  class ChangePlan {
    +denominationMinor
    +count
  }
  Machine --> Product
  Machine --> Transaction
  Machine --> CashInventory
  Transaction --> ChangePlan
```

`Machine` holds the state and the in-flight balance. `Product` is per machine because stock and price are per machine. `Transaction` is the ledger row and the idempotency anchor. `CashInventory` is the counted float, and `ChangePlan` is the physical payout the controller executes. Keep `ChangePlan` derived and stored with the transaction: it is the evidence used when a customer disputes the change they received.

## Selection with inventory, cash, and change

The select path is one transaction: lock the product, check stock and funds, lock the float, prove a change plan exists, then decrement both and write the ledger row. Locking the cash rows in descending denomination order keeps two concurrent sales on different SKUs from deadlocking against each other on the float.

```ts tab="Express service" group="vending-select" groupTitle="Select a product and commit inventory, cash, and change together"
import { Pool } from "pg";

export class VendingService {
  constructor(private readonly db: Pool) {}

  async select(machineId: string, sku: string, insertedMinor: number) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");

      // FOR UPDATE serialises two controllers racing for the last unit.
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

      // Descending order gives every transaction the same lock order, which is
      // what prevents deadlocks between concurrent sales on this machine.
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

  private async dispenseChange(
    client: import("pg").PoolClient,
    machineId: string,
    changeMinor: number
  ) {
    // Re-read inside the same transaction so the plan is built from the rows
    // this transaction holds locked, not from a stale caller-side copy.
    const { rows } = await client.query(
      `SELECT denomination_minor, count FROM cash_inventory
        WHERE machine_id = $1 ORDER BY denomination_minor DESC`,
      [machineId]
    );
    const plan = planChange(rows, changeMinor);
    if (!plan) throw new Error("NO_CHANGE");

    for (const [denominationMinor, count] of plan) {
      await client.query(
        `UPDATE cash_inventory SET count = count - $3
          WHERE machine_id = $1 AND denomination_minor = $2 AND count >= $3`,
        [machineId, denominationMinor, count]
      );
    }
  }
}
```

```ts tab="NestJS service" group="vending-select"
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

```ts tab="Change planner" group="vending-select"
export interface CashCount {
  denomination_minor: number;
  count: number;
}

const MAX_PLAN_DEPTH = 64;

/**
 * Plans a payout from the coins actually in the machine.
 *
 * Greedy is optimal when the denomination set is canonical, which is true for
 * every real coin set: 200, 100, 50, 20, 10, 5, 2, 1. A machine loaded with a
 * non-canonical mix still has to answer honestly, so greedy runs first and a
 * bounded search runs only when greedy cannot finish.
 */
export function planChange(cash: CashCount[], amountMinor: number) {
  if (amountMinor === 0) return new Map<number, number>();

  const denominations = [...cash]
    .filter((row) => row.count > 0)
    .sort((a, b) => b.denomination_minor - a.denomination_minor);

  const greedy = new Map<number, number>();
  let remaining = amountMinor;
  for (const row of denominations) {
    const take = Math.min(Math.floor(remaining / row.denomination_minor), row.count);
    if (take > 0) {
      greedy.set(row.denomination_minor, take);
      remaining -= take * row.denomination_minor;
    }
  }
  if (remaining === 0) return greedy;

  return searchPlan(denominations, amountMinor, 0, new Map(), 0);
}

function searchPlan(
  denominations: CashCount[],
  remaining: number,
  index: number,
  plan: Map<number, number>,
  depth: number
): Map<number, number> | null {
  if (remaining === 0) return new Map(plan);
  if (index >= denominations.length || depth > MAX_PLAN_DEPTH) return null;

  const row = denominations[index];
  const maxTake = Math.min(row.count, Math.floor(remaining / row.denomination_minor));

  for (let take = maxTake; take >= 0; take -= 1) {
    const next = new Map(plan);
    if (take > 0) next.set(row.denomination_minor, take);
    const found = searchPlan(
      denominations,
      remaining - take * row.denomination_minor,
      index + 1,
      next,
      depth + 1
    );
    if (found) return found;
  }
  return null;
}

/**
 * The guard the transaction uses. Zero means "no exact plan exists", which is a
 * rejection: never dispense a product when the change cannot be paid out.
 */
export function availableChange(cash: CashCount[], amountMinor: number) {
  const plan = planChange(cash, amountMinor);
  if (!plan) return 0;
  let total = 0;
  for (const [denominationMinor, count] of plan) total += denominationMinor * count;
  return total;
}
```

Change planning is where interview candidates get caught. Greedy is fine for `1, 2, 5, 10, 20, 50, 100, 200` because that system is canonical — greedy always returns the fewest coins. For an arbitrary set it is not: with coins `1, 3, 4` and a target of 6, greedy takes `4 + 1 + 1` while `3 + 3` is optimal. The float also has counts, so the real question is "is an exact plan *achievable from what is in the hopper*", not "what is the minimum coin count". That is why `availableChange` returns an amount rather than a boolean and why the sale is rejected before the motor turns.

## Persistence: PostgreSQL holds the money, MongoDB holds the story

```sql tab="PostgreSQL" group="vending-store" groupTitle="Two stores with different jobs"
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

-- The idempotency anchor. A retried POST collides on the primary key and reads
-- the outcome instead of starting a second sale.
CREATE TABLE sale_attempts (
  machine_id      UUID NOT NULL REFERENCES machines (id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'claimed'
                    CHECK (status IN ('claimed', 'accepted', 'rejected')),
  transaction_id  UUID REFERENCES transactions (id),
  reason          TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (machine_id, idempotency_key)
);

CREATE INDEX transactions_machine_recent_idx
  ON transactions (machine_id, created_at DESC);
```

```ts tab="MongoDB" group="vending-store"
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

The Mongo collection is append-only and denormalised on purpose: one document per hardware event with whatever the controller reported. When an operator disputes a sale, the Postgres row answers "what did we commit" and the event trail answers "what did the machine physically do". Neither store can answer the other's question.

## Retries, jams, and the dispense saga

The database commit is not the end of the sale. The motor has not turned yet. Treat the dispense as a saga with three outcomes: dispensed, jammed, or unknown. Unknown is the one that costs money, so the recovery step must be safe to run twice.

```ts tab="Idempotent sale submission" group="vending-retry" groupTitle="Surviving retries and a half-finished dispense"
import { Pool } from "pg";
import { VendingService } from "./vending.service";

export interface SaleAttempt {
  machineId: string;
  sku: string;
  insertedMinor: number;
  idempotencyKey: string;
}

/**
 * Claim, then act. The attempt row is inserted and committed before the sale
 * transaction starts, so a crash between the sale commit and the bookkeeping
 * update cannot let a retry dispense again: the second attempt sees 'claimed'
 * and asks the controller to resolve the outcome instead of starting a sale.
 */
export async function submitSale(db: Pool, attempt: SaleAttempt) {
  const claim = await db.query(
    `INSERT INTO sale_attempts (machine_id, idempotency_key)
     VALUES ($1, $2) ON CONFLICT (machine_id, idempotency_key) DO NOTHING
     RETURNING idempotency_key`,
    [attempt.machineId, attempt.idempotencyKey]
  );

  if (!claim.rows[0]) {
    const existing = await db.query(
      `SELECT status, transaction_id, reason FROM sale_attempts
        WHERE machine_id = $1 AND idempotency_key = $2`,
      [attempt.machineId, attempt.idempotencyKey]
    );
    return { ...existing.rows[0], replayed: true };
  }

  try {
    const sale = await new VendingService(db).select(
      attempt.machineId,
      attempt.sku,
      attempt.insertedMinor
    );
    await db.query(
      `UPDATE sale_attempts
          SET status = 'accepted', transaction_id = $3
        WHERE machine_id = $1 AND idempotency_key = $2`,
      [attempt.machineId, attempt.idempotencyKey, sale.transactionId]
    );
    return { ...sale, replayed: false };
  } catch (error) {
    // Record why, so a retry returns the same rejection instead of retrying a
    // sale that can never succeed against the same float.
    await db.query(
      `UPDATE sale_attempts SET status = 'rejected', reason = $3
        WHERE machine_id = $1 AND idempotency_key = $2`,
      [attempt.machineId, attempt.idempotencyKey, (error as Error).message]
    );
    throw error;
  }
}

/**
 * The controller reports what the hardware did. Dispensed is final.
 * Jammed queues a refund and closes the machine to selling.
 *
 * Both statements run on one client: BEGIN on a pool would open a transaction
 * on an arbitrary connection and leave the updates on another.
 */
export async function recordDispenseResult(
  db: Pool,
  transactionId: string,
  result: "dispensed" | "jammed"
) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE transactions SET status = $2 WHERE id = $1 AND status = 'completed'`,
      [transactionId, result]
    );
    if (result === "jammed") {
      await client.query(
        `UPDATE machines SET state = 'error'
          WHERE id = (SELECT machine_id FROM transactions WHERE id = $1)`,
        [transactionId]
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
```

```ts tab="Tests" group="vending-retry"
import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { planChange, availableChange } from "../shared/change";
import { submitSale } from "../express/vending/sale.service";

const db = new Pool({ connectionString: process.env.TEST_DATABASE_URL });

test("greedy change is exact for a canonical coin set", () => {
  const float = [
    { denomination_minor: 100, count: 4 },
    { denomination_minor: 25, count: 2 },
    { denomination_minor: 5, count: 6 },
  ];
  assert.equal(availableChange(float, 130), 130);

  // 130 is one 100 plus one 25 plus one 5: three coins, all from the float.
  assert.deepEqual([...planChange(float, 130)!], [[100, 1], [25, 1], [5, 1]]);

  // No 1-unit coin in this float, so 3 minor units can never be paid out.
  assert.equal(availableChange(float, 3), 0);
});

test("a float that cannot pay the change rejects the sale", async () => {
  const attempt = { machineId: "m-1", sku: "SODA", insertedMinor: 500, idempotencyKey: "sale-1" };
  await assert.rejects(() => submitSale(db, attempt), /NO_CHANGE/);
});

test("the same idempotency key never dispenses twice", async () => {
  const attempt = { machineId: "m-1", sku: "SODA", insertedMinor: 500, idempotencyKey: "sale-2" };
  const [first, second] = await Promise.all([
    submitSale(db, attempt),
    submitSale(db, attempt),
  ]);
  assert.equal(first.replayed || second.replayed, true);
  const { rows } = await db.query(
    `SELECT status, count(*)::int AS attempts FROM sale_attempts
      WHERE machine_id = $1 AND idempotency_key = $2
      GROUP BY status`,
    [attempt.machineId, attempt.idempotencyKey]
  );
  assert.deepEqual(rows, [{ status: "accepted", attempts: 1 }]);
});

test("insufficient funds leaves stock untouched", async () => {
  const before = await db.query(
    `SELECT stock FROM products WHERE machine_id = 'm-1' AND sku = 'SODA'`
  );
  await assert.rejects(
    () => submitSale(db, { machineId: "m-1", sku: "SODA", insertedMinor: 10, idempotencyKey: "sale-3" }),
    /INSUFFICIENT_FUNDS/
  );
  const after = await db.query(
    `SELECT stock FROM products WHERE machine_id = 'm-1' AND sku = 'SODA'`
  );
  assert.equal(after.rows[0].stock, before.rows[0].stock);
});
```

The remaining edge cases are policy, not code:

- **Double selection** — lock the product row and subtract stock in the same transaction.
- **No change** — reject the sale before dispensing; never dispense without a change plan.
- **Cash inventory** — decrement denominations greedily and verify the plan before committing.
- **Cancellation** — refund the inserted balance and return to `Idle` without touching stock.
- **Jam** — mark the transaction failed, do not silently refund, and flag maintenance.
- **Refund abuse** — one refund per transaction id, enforced by a unique index on `(transaction_id, kind)`.
- **Bill acceptance** — a machine that cannot make change for a 20 should refuse the bill at insert time, not fail at select time.

## Production notes

- **Offline sales.** The controller keeps a local balance and a queue of sale attempts. It may complete a sale whose response was lost; the idempotency key is what makes the replay harmless. Sales that never reached the API are reconciled at the next restock visit.
- **Cash reconciliation.** Every restock records counted cash in the machine, cash removed, and coin float loaded. Expected float is derived from the ledger. A drift above a threshold opens an investigation instead of being silently adjusted.
- **State on the wire.** Return the machine state in every sale response. A controller that thinks it is `Idle` while the API has it in `Error` will keep accepting coins.
- **Time.** Sale timestamps come from the API, never from the controller. Controllers with a dead RTC have produced transactions dated in 1970 and broken every daily report.
- **Rollout.** Firmware updates land during low-traffic hours and are staged by region. A bad firmware build once turned the coin acceptor into a 1-second loop and pinned the fleet API's per-machine rate limiter.
- **Change float policy.** Alert when a machine's float falls below the value needed to make change for its highest-priced product; that machine will start rejecting sales it could otherwise complete.

> [!WARNING]
> Do not let the controller decide whether the sale succeeded based on the HTTP status alone. A 200 that is lost in flight and a 200 that never left the server look identical to the controller. The API must expose a cheap `GET /sales/:idempotencyKey` lookup so the controller can resolve an ambiguous attempt before refunding or re-dispensing.

## Bottlenecks

- **Per-machine row locks.** Two sales on the same machine serialise on the product row. That is correct and cheap at a few sales per hour; do not shard it further.
- **Global float contention.** A machine with one hot SKU and a thin float spends time in `NO_CHANGE`. Restock policy, not query tuning, is the fix.
- **Transaction duration.** A sale transaction holds locks across four statements. Any call to an external service (payments, analytics) inside it turns a 5 ms lock into a 300 ms one.
- **Ledger growth.** `transactions` grows with every sale forever. Partition by month or archive after the retention window; reconciliation reports must read from the archive.
- **Write bursts at station opening.** A cluster of 40 machines selling simultaneously is 40 tiny transactions, not a hotspot, unless the ledger index is bloated.
- **Event volume in MongoDB.** Per-coin events multiply writes by five. Batch the insert or log coins as arrays on the sale event.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| DB transaction | Strong consistency | Lock contention |
| Greedy change | Simple | Can fail without planning |
| Event log | Audit and replay | Extra storage |
| In-memory machine | Fast | Lost on restart |
| Idempotency key on every sale | One payment, one dispense | Extra index and conflict handling |
| Commit before dispense | Ledger never loses a paid sale | Jam leaves a committed sale to refund |
| Dispense before commit | No refund path needed | A crash loses money with no ledger row |
| Coins logged as events | Full hardware trace | Write amplification |
| Local controller balance | Works while offline | Reconciliation debt |
| Exact change only | Never underpays a customer | Rejects sales a smarter plan could serve |

## Common mistakes

- Dispensing before the change plan is proven, then discovering the hopper cannot make change.
- Using floating point for money and losing cents on every reconciliation.
- Calling the payment or analytics service inside the stock transaction.
- Letting the controller retry without an idempotency key.
- Marking the transaction complete at commit and forgetting the dispense result entirely.
- Checking stock with a plain `SELECT` and updating later, which oversells the last unit.
- Locking cash rows in arbitrary order and deadlocking two concurrent sales.
- Treating `Error` as recoverable without an operator or a remote reset.
- Growing the ledger with no retention or partition plan.
- Storing the coin float only in the machine, so the API cannot reject an impossible sale.

## Metrics to watch

| Metric | Why it matters | Alert threshold |
| --- | --- | --- |
| Sale transaction p99 | Lock waits and long transactions | above 150 ms |
| `NO_CHANGE` rejection rate per machine | Float policy is failing customers | above 3 percent of attempts |
| Dispense result rate | `jammed` plus `unknown` outcomes | `unknown` above 0.5 percent |
| Idempotent replays | Controller retry rate after timeouts | spike after a deploy |
| Ledger versus counted cash drift | Money lost or double dispensed | anything above rounding |
| Machines in `Error` | Fleet health | above 2 percent of the fleet |
| Sale attempts per machine per minute | Controller loop or firmware bug | above the expected ceiling |
| Restock interval versus stock and float | Route and load planning | product below 10 percent stock |

Verification signals worth reviewing before a release: a concurrent test that submits the same idempotency key twice and asserts one ledger row, a test that drains the float and asserts the sale is rejected before any dispense, and a replay of a month of production sales against the change planner to confirm no plan is ever short.

## Key takeaways

- The state machine is the contract; validate every transition.
- Inventory, cash, and change must commit together.
- Reject before dispensing when change is impossible.
- Keep an event log for audit and support.
- Every sale submission needs an idempotency key and a lookup to resolve an ambiguous retry.
- The commit and the physical dispense are separate steps; model the dispense as a saga with a jam path.

## Next

Read [Design a movie ticket booking system](/topics/design-a-movie-ticket-booking-system) for a seat-level booking design with the same hold, commit, and expire shape.
