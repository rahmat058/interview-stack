---
title: Design Splitwise
summary: Groups, expenses, split strategies, derived balance ledgers, and debt simplification in Express and NestJS with PostgreSQL and MongoDB schemas — including the rounding, correction, and double-settlement bugs that break real ledgers.
difficulty: advanced
topic: design-splitwise
catalogTracks: [backend-system-design]
tags: [system-design, lld, splitwise, express, nestjs, postgresql, mongodb, money, rounding]
objectives:
  - Model users, groups, expenses, splits, and settlements
  - Support equal, exact, percentage, and share-based splits
  - Compute balances and simplify debts deterministically
  - Persist the model in PostgreSQL and MongoDB
  - Correct a posted expense without corrupting existing balances
---

## Overview

Splitwise tracks shared expenses: who paid, who owes what, and how much each person should settle. The hard parts are split arithmetic, rounding, balance direction, and concurrency when two people edit the same group.

The production case in this lesson is Tabs, a shared-expense app for trips and households. It holds 3.2 million expenses per year across 900,000 groups. The median group has four members and 30 expenses; the tail is a 40-person ski trip with 600 expenses and a 300-person office lunch pool that posts in a burst at 12:30. Reads outnumber writes about 20 to 1 because every member opens the group balance screen repeatedly before they pay.

Two failures defined the design. First, an early version stored amounts as decimal euros and split `€100 / 3` per participant with `Math.round`. Each expense lost or created a cent, and after 600 expenses the group's balances summed to `-€4.37` instead of zero — so no suggested transfer set could ever settle the group. Second, expense creation and settlement posting were not idempotent, so a mobile client retrying after a timeout double-posted a `€240` settlement and left two members "paid up" with a phantom balance against a third.

Both are arithmetic and identity problems, not framework problems. That is what this design is about.

## What a Splitwise-style ledger does — and what it does not do

| The design does | Production use |
| --- | --- |
| Record an immutable expense with its splits | Every balance is explainable years later |
| Split money so the parts sum exactly to the total | Group balances sum to zero, always |
| Derive per-user net balances from the ledger | No drift, no mutable total to reconcile |
| Simplify debts into at most `n − 1` transfers | A 40-person group gets a short payment list |
| Post settlements between two users | The loop actually closes |
| Correct a mistake with a reversing entry | Wrong expenses stay auditable |
| Reject a duplicate post from a retried client | No phantom settlements |

| The design does not do by itself | Use instead |
| --- | --- |
| Move real money between accounts | A payment provider or bank rails; this is a ledger only |
| Convert currency | An FX table with a dated rate, stored on the expense |
| Decide who is allowed to edit a group | Membership checks in the authorization layer |
| Remember a receipt image | Object storage, referenced by id |
| Recurring bills and reminders | A scheduler and a notification service |
| Tax, tip, and item-level receipts | Line items with their own allocation |
| Settle by *minimising* the number of transfers globally | An optimisation problem; the greedy pass is a heuristic |
| Replace accounting software | Export to the finance ledger, do not reimplement it |

> [!INFO]
> Balances are a *view* over expenses and settlements, not a column you increment. A derived balance is slower to read and impossible to drift; a materialized balance is faster and needs a reconciliation job that someone forgets to write. Start derived, materialize only when a measured read path demands it.

## Requirements

Functional:

- Create groups and add members.
- Record an expense: payer, amount, currency, participants, split strategy.
- Support equal, exact amount, percentage, and share-weight splits.
- Show per-user net balances within a group.
- Record settlements between two users.
- Simplify debts into a small set of transfers.
- Handle rounding without losing or creating money.

Non-functional:

- The sum of all balances in a group is always zero. This is an invariant, not a best effort.
- Expense creation is idempotent per client reference; a retried `POST` creates one expense.
- The balance screen for a 40-member, 600-expense group returns in under 200 ms.

## Domain model

```mermaid title="Splitwise entity relationships"
erDiagram
  USERS ||--o{ GROUP_MEMBERS : joins
  GROUPS ||--o{ GROUP_MEMBERS : has
  GROUPS ||--o{ EXPENSES : contains
  USERS ||--o{ EXPENSES : pays
  EXPENSES ||--o{ EXPENSE_SPLITS : splits_into
  USERS ||--o{ EXPENSE_SPLITS : owes
  USERS ||--o{ SETTLEMENTS : sends
  USERS ||--o{ SETTLEMENTS : receives

  USERS {
    uuid id
    string name
    string email
  }
  GROUPS {
    uuid id
    string name
    string currency
  }
  EXPENSES {
    uuid id
    uuid group_id
    uuid paid_by
    bigint amount_minor
    string split_type
    timestamptz created_at
  }
  EXPENSE_SPLITS {
    uuid id
    uuid expense_id
    uuid user_id
    bigint amount_minor
  }
  SETTLEMENTS {
    uuid id
    uuid group_id
    uuid from_user
    uuid to_user
    bigint amount_minor
    timestamptz settled_at
  }
```

## Split strategies

| Strategy | Input | Rule | Rounding |
| --- | --- | --- | --- |
| Equal | participants | `total / n` | Distribute the remainder by user id order |
| Exact | per-user amount | Sum must equal total | Reject mismatches |
| Percentage | per-user percent | Sum must equal 100 | Round down, distribute remainder |
| Shares | per-user weight | `total × weight / sum(weights)` | Largest remainder method |

Always store amounts as integer minor units. Use the **largest remainder** method so the split amounts sum exactly to the expense total.

The largest remainder method is three steps: compute each participant's exact fractional share, floor it, then hand the leftover minor units to the participants with the biggest fractional parts, one each, in descending order. The result is deterministic, sums exactly, and never gives anyone more than one extra unit.

```ts tab="Equal" group="split-strategies" groupTitle="Split resolution in integer minor units"
// shared/split-equal.ts
export function splitEqual(totalMinor: number, userIds: string[]) {
  if (userIds.length === 0) throw new Error("NO_PARTICIPANTS");

  const base = Math.floor(totalMinor / userIds.length);
  let remainder = totalMinor - base * userIds.length;

  // The remainder is at most n - 1, so the first few users get one extra unit.
  // Deterministic order matters: the same expense must always split the same
  // way, or two clients see different numbers for one receipt.
  return userIds.map((userId) => {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    return { userId, amountMinor: base + extra };
  });
}
```

```ts tab="Shares and percentage" group="split-strategies"
// shared/split-weights.ts
export function splitByWeights(totalMinor: number, weights: Array<{ userId: string; weight: number }>) {
  const totalWeight = weights.reduce((sum, entry) => sum + entry.weight, 0);
  // A zero weight sum is a data error, not a division to be tolerated: NaN
  // amounts would be written to the ledger and never reconcile.
  if (totalWeight <= 0) throw new Error("INVALID_WEIGHTS");

  const raw = weights.map((entry) => ({
    userId: entry.userId,
    exact: (totalMinor * entry.weight) / totalWeight,
  }));

  const floored = raw.map((entry) => ({ userId: entry.userId, amountMinor: Math.floor(entry.exact) }));
  let remainder = totalMinor - floored.reduce((sum, entry) => sum + entry.amountMinor, 0);

  // Largest remainder: biggest fractional part gets the leftover unit first.
  const byFraction = [...raw]
    .map((entry, index) => ({ index, fraction: entry.exact - Math.floor(entry.exact) }))
    .sort((a, b) => b.fraction - a.fraction);

  for (const item of byFraction) {
    if (remainder <= 0) break;
    floored[item.index].amountMinor += 1;
    remainder -= 1;
  }
  return floored;
}

export function splitByPercentage(
  totalMinor: number,
  entries: Array<{ userId: string; percentage: number }>
) {
  const totalPercent = entries.reduce((sum, entry) => sum + entry.percentage, 0);
  // Compare in hundredths. 33.33 + 33.33 + 33.34 is 100.00000000000001 in
  // floating point, and a strict === 100 check rejects a perfectly valid split.
  if (Math.round(totalPercent * 100) !== 10_000) throw new Error("SPLIT_PERCENT_MISMATCH");

  return splitByWeights(
    totalMinor,
    entries.map((entry) => ({ userId: entry.userId, weight: entry.percentage }))
  );
}
```

```ts tab="Exact and dispatcher" group="split-strategies"
// shared/resolve-splits.ts
import { splitEqual } from "./split-equal";
import { splitByPercentage, splitByWeights } from "./split-weights";

export type SplitType = "equal" | "exact" | "percentage" | "shares";

export interface Participant {
  userId: string;
  weight?: number;
  amountMinor?: number;
  percentage?: number;
}

// The single server-side entry point. Never trust a client-supplied split
// array: recompute it here and store the result.
export function resolveSplits(input: {
  amountMinor: number;
  splitType: SplitType;
  participants: Participant[];
}) {
  const participants = input.participants;

  switch (input.splitType) {
    case "equal":
      return splitEqual(input.amountMinor, participants.map((entry) => entry.userId));

    case "shares":
      return splitByWeights(
        input.amountMinor,
        participants.map((entry) => ({ userId: entry.userId, weight: entry.weight ?? 1 }))
      );

    case "percentage":
      return splitByPercentage(
        input.amountMinor,
        participants.map((entry) => ({ userId: entry.userId, percentage: entry.percentage ?? 0 }))
      );

    case "exact": {
      const splits = participants.map((entry) => ({
        userId: entry.userId,
        amountMinor: entry.amountMinor ?? 0,
      }));
      const sum = splits.reduce((total, entry) => total + entry.amountMinor, 0);
      if (splits.some((entry) => entry.amountMinor < 0)) throw new Error("NEGATIVE_SPLIT");
      // The exact strategy is the only one that can be wrong by construction.
      if (sum !== input.amountMinor) throw new Error("SPLIT_TOTAL_MISMATCH");
      return splits;
    }
  }
}
```

## Balance and debt simplification

A user's net balance in a group is:

`paid − owed + settlementsSent − settlementsReceived`

Positive means the group owes them; negative means they owe the group. Because every expense contributes `+total` to one payer and `−total` in split amounts that sum to `total`, the sum over all users is always zero — provided the splits sum exactly. That is why the rounding work above is a correctness requirement and not a nicety.

```mermaid title="From expenses to suggested transfers"
flowchart LR
  E[Expenses] --> P[Paid per user]
  E --> O[Splits owed per user]
  T[Settlements] --> SO[Sent per user]
  T --> SI[Received per user]
  P --> N[Net balance per user]
  O --> N
  SO --> N
  SI --> N
  N --> Z{Every balance zero}
  Z -->|yes| Done[Group is settled]
  Z -->|no| Match[Greedy match of largest creditor and largest debtor]
  Match --> Out[At most n minus 1 transfers]
```

Debt simplification greedily matches the largest creditor with the largest debtor, producing at most `n − 1` transfers. It is not the minimum number of transfers — that problem is NP-hard in general — but it is deterministic, fast, and good enough that a 40-person group sees 39 transfers instead of 780.

```ts tab="Balances" group="split-read" groupTitle="Derived balances, simplification, and settlement"
// express/splitwise/expenses.service.ts
async balances(groupId: string) {
  const { rows } = await this.db.query(
    `WITH paid AS (
       SELECT paid_by AS user_id, SUM(amount_minor) AS amount
         FROM expenses WHERE group_id = $1 GROUP BY paid_by
     ), owed AS (
       SELECT es.user_id, SUM(es.amount_minor) AS amount
         FROM expense_splits es
         JOIN expenses e ON e.id = es.expense_id
        WHERE e.group_id = $1
        GROUP BY es.user_id
     ), settled_out AS (
       SELECT from_user AS user_id, SUM(amount_minor) AS amount
         FROM settlements WHERE group_id = $1 GROUP BY from_user
     ), settled_in AS (
       SELECT to_user AS user_id, SUM(amount_minor) AS amount
         FROM settlements WHERE group_id = $1 GROUP BY to_user
     )
     SELECT u.user_id,
            COALESCE(p.amount, 0) - COALESCE(o.amount, 0)
            + COALESCE(si.amount, 0) - COALESCE(so.amount, 0) AS net_minor
       FROM (
         SELECT user_id FROM paid
         UNION SELECT user_id FROM owed
         UNION SELECT user_id FROM settled_out
         UNION SELECT user_id FROM settled_in
       ) u
       LEFT JOIN paid p ON p.user_id = u.user_id
       LEFT JOIN owed o ON o.user_id = u.user_id
       LEFT JOIN settled_out so ON so.user_id = u.user_id
       LEFT JOIN settled_in si ON si.user_id = u.user_id`,
    [groupId]
  );
  return rows;
}
```

```ts tab="Simplification" group="split-read"
// shared/simplify.ts
export function simplifyDebts(balances: Map<string, number>) {
  const creditors = [...balances.entries()].filter(([, amount]) => amount > 0);
  const debtors = [...balances.entries()].filter(([, amount]) => amount < 0);
  creditors.sort((a, b) => b[1] - a[1]);
  debtors.sort((a, b) => a[1] - b[1]);

  const transfers: Array<{ from: string; to: string; amountMinor: number }> = [];
  let i = 0;
  let j = 0;

  // Each iteration zeroes at least one side, so the loop runs at most n - 1
  // times and the output is bounded by the number of non-zero balances.
  while (i < creditors.length && j < debtors.length) {
    const [creditor, credit] = creditors[i];
    const [debtor, debt] = debtors[j];
    const amount = Math.min(credit, -debt);
    transfers.push({ from: debtor, to: creditor, amountMinor: amount });

    creditors[i][1] -= amount;
    debtors[j][1] += amount;
    if (creditors[i][1] === 0) i += 1;
    if (debtors[j][1] === 0) j += 1;
  }

  return transfers;
}
```

```ts tab="Settlement" group="split-read"
// express/splitwise/settlements.repository.ts
import { Pool } from "pg";

export async function postSettlement(
  db: Pool,
  input: {
    groupId: string;
    fromUser: string;
    toUser: string;
    amountMinor: number;
    clientRef: string;
  }
) {
  if (input.fromUser === input.toUser) throw new Error("SELF_SETTLEMENT");
  if (input.amountMinor <= 0) throw new Error("INVALID_AMOUNT");

  // client_ref is the mobile client's idempotency key. The unique index turns
  // a retry into a conflict we can read, instead of a second settlement.
  const { rows } = await db.query(
    `INSERT INTO settlements (group_id, from_user, to_user, amount_minor, client_ref)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (group_id, client_ref) DO UPDATE
       SET client_ref = EXCLUDED.client_ref
     RETURNING id, amount_minor`,
    [input.groupId, input.fromUser, input.toUser, input.amountMinor, input.clientRef]
  );
  return rows[0];
}
```

## Write paths

```ts tab="Express" group="split-write" groupTitle="The same expense write in Express and NestJS"
// express/splitwise/expenses.service.ts
import { Pool } from "pg";
import { resolveSplits, SplitType, Participant } from "../../shared/resolve-splits";

export class ExpenseService {
  constructor(private readonly db: Pool) {}

  async createExpense(input: {
    groupId: string;
    paidBy: string;
    amountMinor: number;
    splitType: SplitType;
    participants: Participant[];
    clientRef: string;
  }) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      // Splits are computed here, inside the transaction, from the amount. The
      // client never gets to send the split array, so it cannot post a receipt
      // whose parts do not add up.
      const splits = resolveSplits(input);
      const total = splits.reduce((sum, split) => sum + split.amountMinor, 0);
      if (total !== input.amountMinor) throw new Error("SPLIT_TOTAL_MISMATCH");

      const { rows } = await client.query(
        `INSERT INTO expenses (group_id, paid_by, amount_minor, split_type, client_ref)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (group_id, client_ref) DO NOTHING
         RETURNING id, created_at`,
        [input.groupId, input.paidBy, input.amountMinor, input.splitType, input.clientRef]
      );

      if (!rows[0]) {
        // The same client reference already posted this expense. Return the
        // original instead of creating a duplicate, and let the caller 200.
        const existing = await client.query(
          `SELECT id, created_at FROM expenses WHERE group_id = $1 AND client_ref = $2`,
          [input.groupId, input.clientRef]
        );
        await client.query("COMMIT");
        return { expenseId: existing.rows[0].id, created: false };
      }

      const expenseId = rows[0].id;
      for (const split of splits) {
        await client.query(
          `INSERT INTO expense_splits (expense_id, user_id, amount_minor)
           VALUES ($1, $2, $3)`,
          [expenseId, split.userId, split.amountMinor]
        );
      }

      await client.query("COMMIT");
      return { expenseId, splits, created: true };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
```

```ts tab="NestJS" group="split-write"
// nestjs/splitwise/expenses.service.ts
import { Inject, Injectable, BadRequestException } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../database/pg.provider";
import { resolveSplits } from "../../shared/resolve-splits";

@Injectable()
export class ExpensesService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async createExpense(input: CreateExpenseInput) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const splits = resolveSplits(input);
      const total = splits.reduce((sum, split) => sum + split.amountMinor, 0);
      if (total !== input.amountMinor) throw new BadRequestException("SPLIT_TOTAL_MISMATCH");

      const { rows } = await client.query(
        `INSERT INTO expenses (group_id, paid_by, amount_minor, split_type, client_ref)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (group_id, client_ref) DO NOTHING
         RETURNING id`,
        [input.groupId, input.paidBy, input.amountMinor, input.splitType, input.clientRef]
      );
      if (!rows[0]) {
        await client.query("COMMIT");
        return { created: false };
      }

      // One round trip for all splits instead of a loop: UNNEST turns two
      // arrays into rows, which matters for a 40-person expense.
      await client.query(
        `INSERT INTO expense_splits (expense_id, user_id, amount_minor)
         SELECT $1, * FROM UNNEST($2::uuid[], $3::bigint[])`,
        [rows[0].id, splits.map((split) => split.userId), splits.map((split) => split.amountMinor)]
      );

      await client.query("COMMIT");
      return { expenseId: rows[0].id, splits, created: true };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
```

```ts tab="Routes and controller" group="split-write"
// express/splitwise/expenses.routes.ts
// const router = Router();  // registered in app.ts under /api
router.post("/groups/:groupId/expenses", async (req, res, next) => {
  try {
    const expense = await service.createExpense({
      groupId: req.params.groupId,
      ...req.body,
      // Fall back to the request id so an older client is still idempotent.
      clientRef: req.body.clientRef ?? req.headers["x-request-id"],
    });
    res.status(expense.created ? 201 : 200).json(expense);
  } catch (error) {
    next(error);
  }
});

router.get("/groups/:groupId/balances", async (req, res, next) => {
  try {
    res.json(await service.balances(req.params.groupId));
  } catch (error) {
    next(error);
  }
});

// nestjs/splitwise/expenses.controller.ts
@Controller("groups/:groupId")
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Post("expenses")
  create(@Param("groupId") groupId: string, @Body() body: CreateExpenseDto) {
    return this.expenses.createExpense({ groupId, ...body });
  }

  @Get("balances")
  balances(@Param("groupId") groupId: string) {
    return this.expenses.balances(groupId);
  }
}
```

## Persistence

```sql tab="PostgreSQL" group="split-persistence" groupTitle="The ledger in PostgreSQL and MongoDB"
-- postgres/splitwise.sql
CREATE TABLE groups (
  id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name     TEXT NOT NULL,
  currency CHAR(3) NOT NULL
);

CREATE TABLE group_members (
  group_id UUID NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  user_id  UUID NOT NULL,
  PRIMARY KEY (group_id, user_id)
);

CREATE TABLE expenses (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id     UUID NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  paid_by      UUID NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  split_type   TEXT NOT NULL CHECK (split_type IN ('equal', 'exact', 'percentage', 'shares')),
  client_ref   TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Idempotency: a retried POST from the same client is one expense.
  UNIQUE (group_id, client_ref)
);

CREATE TABLE expense_splits (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_id   UUID NOT NULL REFERENCES expenses (id) ON DELETE CASCADE,
  user_id      UUID NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  UNIQUE (expense_id, user_id)
);

CREATE TABLE settlements (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id     UUID NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
  from_user    UUID NOT NULL,
  to_user      UUID NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  client_ref   TEXT NOT NULL,
  settled_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_user <> to_user),
  UNIQUE (group_id, client_ref)
);

CREATE INDEX expenses_group_idx ON expenses (group_id, created_at DESC);
CREATE INDEX splits_expense_idx ON expense_splits (expense_id);
CREATE INDEX splits_user_idx ON expense_splits (user_id);
CREATE INDEX settlements_group_idx ON settlements (group_id, settled_at DESC);
```

```ts tab="MongoDB" group="split-persistence"
// mongo/splitwise.model.ts
import { Schema, model } from "mongoose";

const SplitSchema = new Schema(
  {
    userId: { type: String, required: true },
    amountMinor: { type: Number, required: true },
  },
  { _id: false }
);

const ExpenseSchema = new Schema(
  {
    groupId: { type: String, required: true, index: true },
    paidBy: { type: String, required: true },
    amountMinor: { type: Number, required: true, min: 1 },
    splitType: { type: String, enum: ["equal", "exact", "percentage", "shares"], required: true },
    clientRef: { type: String, required: true },
    // Splits are bounded by group size and always read with the expense, so
    // embedding them is one read instead of a join.
    splits: { type: [SplitSchema], required: true },
  },
  { timestamps: true }
);
ExpenseSchema.index({ groupId: 1, createdAt: -1 });
ExpenseSchema.index({ groupId: 1, clientRef: 1 }, { unique: true });

const SettlementSchema = new Schema({
  groupId: { type: String, required: true, index: true },
  fromUser: { type: String, required: true },
  toUser: { type: String, required: true },
  amountMinor: { type: Number, required: true, min: 1 },
  clientRef: { type: String, required: true },
  settledAt: { type: Date, default: Date.now },
});
SettlementSchema.index({ groupId: 1, clientRef: 1 }, { unique: true });

export const Expense = model("Expense", ExpenseSchema);
export const Settlement = model("Settlement", SettlementSchema);
```

```ts tab="MongoDB repository" group="split-persistence"
// mongo/splitwise.repository.ts
import { Expense } from "./splitwise.model";
import { resolveSplits } from "../../shared/resolve-splits";

export async function createExpense(input: CreateExpenseInput) {
  const splits = resolveSplits(input);
  const total = splits.reduce((sum, split) => sum + split.amountMinor, 0);
  if (total !== input.amountMinor) throw new Error("SPLIT_TOTAL_MISMATCH");

  return Expense.create({
    groupId: input.groupId,
    paidBy: input.paidBy,
    amountMinor: input.amountMinor,
    splitType: input.splitType,
    clientRef: input.clientRef,
    splits,
  });
}

// Compute balances with an aggregation over expenses and settlements, or
// maintain a balances collection updated in a transaction. The derived approach
// is simpler to correct; the materialized approach is faster to read.
export async function balances(groupId: string) {
  return Expense.aggregate([
    { $match: { groupId } },
    {
      $project: {
        paidBy: 1,
        paid: "$amountMinor",
        owed: { $sum: "$splits.amountMinor" },
      },
    },
    {
      $group: {
        _id: "$paidBy",
        paid: { $sum: "$paid" },
        owed: { $sum: "$owed" },
      },
    },
    { $project: { _id: 0, userId: "$_id", netMinor: { $subtract: ["$paid", "$owed"] } } },
  ]);
}
```

## Corrections and edge cases

An expense is immutable once posted. Correcting it means posting a reversing entry and, optionally, the corrected expense — never editing amounts in place, because the original split rows may already be reflected in a screenshot, an export, or a settlement decision.

- **Concurrent edits** — wrap an expense plus its splits in a transaction; never write the expense first and splits later without one.
- **Rounding** — use the largest remainder method and assert the split sum equals the total before commit.
- **Currency** — store the currency on the group and reject mixed-currency expenses unless you have an FX table with a dated rate stored on the expense.
- **Deleting an expense** — soft-delete and write a reversing entry, or cascade splits inside a transaction.
- **Settlement duplicates** — a unique client reference, as in the repository above.
- **Removing a member** — reject while their net balance is non-zero, or the group can never settle.
- **Negative and zero amounts** — a refund is a reversing expense, not a negative split.
- **Payer not in the participants** — legitimate (someone paid for others); make sure the balance formula counts it.

> [!WARNING]
> If any expense is stored with splits that do not sum to its total, the group's balances will never sum to zero, and the simplifier will emit a transfer list that leaves a residue. Compute splits on the server, assert `sum(splits) === amount` inside the transaction, and add a nightly check: `SELECT group_id FROM expenses e JOIN expense_splits s ON s.expense_id = e.id GROUP BY e.id, e.group_id HAVING SUM(s.amount_minor) <> MAX(e.amount_minor)` must return nothing.

## Production notes

- **One transaction per expense.** The expense row and its split rows commit together, or a partially written receipt has to be found by a human.
- **Server-side splits only.** Recompute from `amount` and strategy; treat a client-supplied split array as an input to compare against, never as the record.
- **Materialize late.** Add a `group_balances` table only after the balance query is measurably too slow, and pair it with a reconciliation job that recomputes from the ledger nightly.
- **Read replicas for the balance screen.** Balances tolerate a few seconds of staleness far better than the write path tolerates contention.
- **Currency is a group property.** Mixed-currency expenses need the FX rate stored on the row so a balance computed next year uses the same rate as the one shown today.
- **Exports and audits.** Every balance endpoint should be reproducible from the ledger rows; that property is what makes support conversations short.
- **User deletion.** Keep the ledger rows and anonymize the profile; deleting a user with expenses breaks historical balances.

## Bottlenecks

- **Balance query cost.** A 40-member group with 600 expenses is 600 split rows plus settlements; fine. A 300-member office pool with 80,000 expenses is four sequential aggregate scans. Add an index on `(group_id)` covering the join columns, and materialize for the largest groups only.
- **Hot group writes.** The office pool posts 300 expenses in one minute at lunch. Row inserts are cheap; the `UNIQUE (group_id, client_ref)` index and its b-tree are the contention point, not the data.
- **Split row volume.** Splits are `expenses × participants`. A 300-participant expense writes 300 rows in one transaction, so batch the insert with `UNNEST` and keep the transaction short.
- **Materialized balance contention.** If you maintain totals, every expense locks the rows of every participant in that group — a serialization point per group.
- **Simplification on read.** `O(n log n)` over `n` members is nothing at 40 and noticeable at 5,000. Cache the result per group and invalidate on write.
- **Reporting.** Month-end exports scanning the whole table compete with the balance screen. Run them on a replica.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Derived balances | Always correctable | More read work |
| Materialized balances | Fast reads | Reconciliation and update contention |
| Embedded splits in Mongo | One read per expense | Document growth |
| Relational splits | Constraints and joins | More tables |
| Greedy simplification | Simple, deterministic | Not always the minimum transfers |
| Exact integer math | No drift | Requires careful rounding |
| Immutable expenses with reversals | Auditable corrections | More rows and a UI that explains them |
| Server-computed splits | Cannot be forged or summed wrong | Clients cannot suggest a custom split without a round trip |

## Common mistakes

- Using floats for money and discovering the residue 600 expenses later.
- Rounding each participant's share independently and never checking the sum against the total.
- Getting the sign of a balance backwards, so the app asks the person who is owed money to pay.
- Trusting a client-supplied split array.
- Allowing a settlement from a user to themselves, or a zero-amount settlement that then blocks the unique key.
- Editing a posted expense in place, so old screenshots and exports disagree with the ledger.
- Removing a member who still has a non-zero balance.
- Counting a settlement as an expense, which double-counts the payment.
- Computing the percentage sum with `=== 100` on floats.
- Storing currency on each expense but summing across currencies anyway.
- Recomputing simplification client-side, so two members see different suggested transfers.

## Metrics to watch

- **Split integrity violations.** The `sum(splits) <> amount` check must return zero rows, always. Alert on any row.
- **Group balance drift.** `abs(sum(net_minor))` per group must be zero; a nonzero value is a rounding or settlement bug.
- **Transfers per settlement screen.** Compare with `n − 1`; if it exceeds that, the simplifier is not being used or the balances are malformed.
- **Expense write p50 and p99**, split into split computation, insert, and commit.
- **Idempotency conflicts per minute.** A rising rate means clients retry aggressively — useful signal, not an error.
- **Duplicate settlement attempts rejected.** Every one of these prevented a phantom balance.
- **Balance endpoint latency by group size**, plus rows scanned; watch the 99th-percentile group.
- **Corrections and reversals per week.** A spike usually means an input validation gap.

## Verification

- Equal split of 100 across 3 users yields `[34, 33, 33]`.
- Share split of 100 with weights `[1, 1, 1]` sums to 100.
- Percentage split rejects totals that do not equal 100%.
- Balance calculation matches a hand-computed ledger.
- Debt simplification produces at most `n − 1` transfers and zeroes all balances.
- Concurrent expense creation in one group does not break split constraints.
- A retried create with the same `client_ref` yields one expense.

```ts tab="Rounding" group="split-tests" groupTitle="Tests that protect the money"
// tests/splits.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { splitEqual } from "../shared/split-equal";
import { splitByWeights, splitByPercentage } from "../shared/split-weights";

test("equal split distributes the remainder and sums exactly", () => {
  const splits = splitEqual(100, ["u1", "u2", "u3"]);
  assert.deepEqual(splits.map((s) => s.amountMinor), [34, 33, 33]);
  assert.equal(splits.reduce((sum, s) => sum + s.amountMinor, 0), 100);
});

test("weighted split uses largest remainder", () => {
  const splits = splitByWeights(100, [
    { userId: "u1", weight: 1 },
    { userId: "u2", weight: 1 },
    { userId: "u3", weight: 1 },
  ]);
  assert.equal(splits.reduce((sum, s) => sum + s.amountMinor, 0), 100);
});

test("percentage split rejects a total other than one hundred", () => {
  assert.throws(
    () =>
      splitByPercentage(1000, [
        { userId: "u1", percentage: 60 },
        { userId: "u2", percentage: 30 },
      ]),
    /SPLIT_PERCENT_MISMATCH/
  );
});
```

```ts tab="Simplification" group="split-tests"
// tests/simplify.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { simplifyDebts } from "../shared/simplify";

test("settles everyone in at most n minus 1 transfers", () => {
  const balances = new Map([
    ["a", 7000],
    ["b", -3000],
    ["c", -4000],
  ]);

  const transfers = simplifyDebts(balances);
  assert.equal(transfers.length, 2);
  assert.equal(
    transfers.reduce((sum, transfer) => sum + transfer.amountMinor, 0),
    7000
  );

  // Applying the transfers must zero every balance.
  for (const transfer of transfers) {
    balances.set(transfer.from, (balances.get(transfer.from) ?? 0) + transfer.amountMinor);
    balances.set(transfer.to, (balances.get(transfer.to) ?? 0) - transfer.amountMinor);
  }
  assert.ok([...balances.values()].every((amount) => amount === 0));
});

test("an already settled group produces no transfers", () => {
  assert.deepEqual(simplifyDebts(new Map([["a", 0], ["b", 0]])), []);
});
```

```ts tab="Idempotent write" group="split-tests"
// tests/expenses.idempotency.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { ExpenseService } from "../express/splitwise/expenses.service";

test("a retried create with the same client reference creates one expense", async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL });
  const service = new ExpenseService(db);
  const input = {
    groupId: process.env.TEST_GROUP_ID!,
    paidBy: process.env.TEST_USER_ID!,
    amountMinor: 24000,
    splitType: "equal" as const,
    participants: [{ userId: process.env.TEST_USER_ID! }, { userId: process.env.TEST_PEER_ID! }],
    clientRef: "trip-2026-expense-17",
  };

  const [first, second] = await Promise.all([
    service.createExpense(input),
    service.createExpense(input),
  ]);

  assert.equal(first.expenseId, second.expenseId);
  assert.equal([first.created, second.created].filter(Boolean).length, 1);

  const { rows } = await db.query(
    `SELECT count(*)::int AS total FROM expenses WHERE group_id = $1 AND client_ref = $2`,
    [input.groupId, input.clientRef]
  );
  assert.equal(rows[0].total, 1);

  await db.end();
});
```

## Key takeaways

- Store money as integer minor units and make splits sum exactly.
- Derive balances from expenses and settlements; do not trust a mutable total.
- Debt simplification is a greedy match of creditors and debtors, bounded by `n − 1` transfers.
- Compute splits on the server inside the transaction, and assert the total before commit.
- Correct with reversing entries; an immutable ledger is what makes balances explainable.
- Express and NestJS share the same transaction and split logic; only the wiring differs.

## Next

Read [Design a parking lot](/topics/design-a-parking-lot) for another stateful transactional design, and [PostgreSQL transactions and isolation](/topics/acid-properties) for the locking details behind these transactions.
