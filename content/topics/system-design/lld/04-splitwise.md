---
title: Design Splitwise
summary: Groups, expenses, split strategies, balance ledgers, and debt simplification in Express and NestJS with PostgreSQL and MongoDB schemas.
difficulty: advanced
topic: design-splitwise
catalogTracks: [backend-system-design]
tags: [system-design, lld, splitwise, express, nestjs, postgresql, mongodb]
objectives:
  - Model users, groups, expenses, splits, and settlements
  - Support equal, exact, percentage, and share-based splits
  - Compute balances and simplify debts deterministically
  - Persist the model in PostgreSQL and MongoDB
---

## Overview

Splitwise tracks shared expenses: who paid, who owes what, and how much each person should settle. The hard parts are split arithmetic, rounding, balance direction, and concurrency when two people edit the same group.

I model expenses as immutable records with splits, and derive balances from a ledger of expense splits and settlements. A derived balance prevents drift and makes corrections auditable.

## Requirements

- Create groups and add members.
- Record an expense: payer, amount, currency, participants, split strategy.
- Support equal, exact amount, percentage, and share-weight splits.
- Show per-user net balances within a group.
- Record settlements between two users.
- Simplify debts into a small set of transfers.
- Handle rounding without losing or creating money.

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

```ts
export function splitEqual(totalMinor: number, userIds: string[]) {
  const base = Math.floor(totalMinor / userIds.length);
  let remainder = totalMinor - base * userIds.length;
  return userIds.map((userId) => {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    return { userId, amountMinor: base + extra };
  });
}

export function splitByWeights(totalMinor: number, weights: Array<{ userId: string; weight: number }>) {
  const totalWeight = weights.reduce((sum, entry) => sum + entry.weight, 0);
  const raw = weights.map((entry) => ({
    userId: entry.userId,
    exact: (totalMinor * entry.weight) / totalWeight,
  }));
  const floored = raw.map((entry) => ({ userId: entry.userId, amountMinor: Math.floor(entry.exact) }));
  let remainder = totalMinor - floored.reduce((sum, entry) => sum + entry.amountMinor, 0);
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
```

## Balance and debt simplification

A user's net balance in a group is:

`paid − owed + settlementsSent − settlementsReceived`

Positive means the group owes them; negative means they owe the group. Debt simplification greedily matches the largest creditor with the largest debtor, producing at most `n − 1` transfers.

```ts
export function simplifyDebts(balances: Map<string, number>) {
  const creditors = [...balances.entries()].filter(([, amount]) => amount > 0);
  const debtors = [...balances.entries()].filter(([, amount]) => amount < 0);
  creditors.sort((a, b) => b[1] - a[1]);
  debtors.sort((a, b) => a[1] - b[1]);

  const transfers: Array<{ from: string; to: string; amountMinor: number }> = [];
  let i = 0;
  let j = 0;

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

## Express implementation

```ts title="express/splitwise/expenses.service.ts"
import { Pool } from "pg";
import { splitByWeights } from "./split";

export class ExpenseService {
  constructor(private readonly db: Pool) {}

  async createExpense(input: {
    groupId: string;
    paidBy: string;
    amountMinor: number;
    splitType: "equal" | "exact" | "percentage" | "shares";
    participants: Array<{ userId: string; weight?: number; amountMinor?: number }>;
  }) {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const splits = resolveSplits(input);
      const total = splits.reduce((sum, split) => sum + split.amountMinor, 0);
      if (total !== input.amountMinor) throw new Error("SPLIT_TOTAL_MISMATCH");

      const { rows } = await client.query(
        `INSERT INTO expenses (group_id, paid_by, amount_minor, split_type)
         VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
        [input.groupId, input.paidBy, input.amountMinor, input.splitType]
      );
      const expenseId = rows[0].id;

      for (const split of splits) {
        await client.query(
          `INSERT INTO expense_splits (expense_id, user_id, amount_minor)
           VALUES ($1, $2, $3)`,
          [expenseId, split.userId, split.amountMinor]
        );
      }

      await client.query("COMMIT");
      return { expenseId, splits };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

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
}
```

```ts title="express/splitwise/expenses.routes.ts"
router.post("/groups/:groupId/expenses", async (req, res, next) => {
  try {
    const expense = await service.createExpense({
      groupId: req.params.groupId,
      ...req.body,
    });
    res.status(201).json(expense);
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
```

## NestJS implementation

```ts title="nestjs/splitwise/expenses.service.ts"
import { Inject, Injectable, BadRequestException } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../database/pg.provider";
import { resolveSplits } from "./split";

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
        `INSERT INTO expenses (group_id, paid_by, amount_minor, split_type)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [input.groupId, input.paidBy, input.amountMinor, input.splitType]
      );

      await client.query(
        `INSERT INTO expense_splits (expense_id, user_id, amount_minor)
         SELECT $1, * FROM UNNEST($2::uuid[], $3::bigint[])`,
        [rows[0].id, splits.map((s) => s.userId), splits.map((s) => s.amountMinor)]
      );

      await client.query("COMMIT");
      return { expenseId: rows[0].id, splits };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
```

```ts title="nestjs/splitwise/expenses.controller.ts"
import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { ExpensesService } from "./expenses.service";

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

## PostgreSQL persistence

```sql title="postgres/splitwise.sql"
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
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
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
  settled_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_user <> to_user)
);

CREATE INDEX expenses_group_idx ON expenses (group_id, created_at DESC);
CREATE INDEX splits_expense_idx ON expense_splits (expense_id);
```

The expense and its splits are written in one transaction. A constraint ensures each participant appears once per expense. Balances should be computed from these rows, not stored as mutable totals, unless you add a materialized summary with a reconciliation job.

## MongoDB persistence

In MongoDB, embed splits inside the expense document. Splits are bounded by group size and are always read with the expense.

```ts title="mongo/splitwise.model.ts"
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
    splits: { type: [SplitSchema], required: true },
  },
  { timestamps: true }
);
ExpenseSchema.index({ groupId: 1, createdAt: -1 });

const SettlementSchema = new Schema({
  groupId: { type: String, required: true, index: true },
  fromUser: { type: String, required: true },
  toUser: { type: String, required: true },
  amountMinor: { type: Number, required: true, min: 1 },
  settledAt: { type: Date, default: Date.now },
});

export const Expense = model("Expense", ExpenseSchema);
export const Settlement = model("Settlement", SettlementSchema);
```

```ts title="mongo/splitwise.repository.ts"
export async function createExpense(input: CreateExpenseInput) {
  const splits = resolveSplits(input);
  const total = splits.reduce((sum, split) => sum + split.amountMinor, 0);
  if (total !== input.amountMinor) throw new Error("SPLIT_TOTAL_MISMATCH");

  return Expense.create({
    groupId: input.groupId,
    paidBy: input.paidBy,
    amountMinor: input.amountMinor,
    splitType: input.splitType,
    splits,
  });
}
```

Compute balances with an aggregation over `expenses` and `settlements`, or maintain a `balances` collection updated in a transaction. The derived approach is simpler to correct; the materialized approach is faster to read.

## Concurrency and rounding

- **Concurrent edits** — wrap an expense plus its splits in a transaction; never write the expense first and splits later without one.
- **Rounding** — use the largest remainder method and assert the split sum equals the total before commit.
- **Currency** — store the currency on the group and reject mixed-currency expenses unless you have an FX table.
- **Deleting an expense** — soft-delete and write a reversing entry, or cascade splits inside a transaction.
- **Settlement duplicates** — accept an idempotency key or a unique client reference to prevent double settlement.

## Tests

- Equal split of 100 across 3 users yields `[34, 33, 33]`.
- Share split of 100 with weights `[1, 1, 1]` sums to 100.
- Percentage split rejects totals that do not equal 100%.
- Balance calculation matches a hand-computed ledger.
- Debt simplification produces at most `n − 1` transfers and zeroes all balances.
- Concurrent expense creation in one group does not break split constraints.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Derived balances | Always correctable | More read work |
| Materialized balances | Fast reads | Reconciliation and update contention |
| Embedded splits in Mongo | One read per expense | Document growth |
| Relational splits | Constraints and joins | More tables |
| Greedy simplification | Simple, deterministic | Not always the minimum transfers |
| Exact integer math | No drift | Requires careful rounding |

## Key takeaways

- Store money as integer minor units and make splits sum exactly.
- Derive balances from expenses and settlements; do not trust a mutable total.
- Debt simplification is a greedy match of creditors and debtors.
- Express and NestJS share the same transaction and split logic; only the wiring differs.

## Next

Read [Design a parking lot](/topics/design-a-parking-lot) for another stateful transactional design, and [PostgreSQL transactions and isolation](/topics/acid-properties) for the locking details behind these transactions.
