---
topic: 1nf
title: 1NF
lesson: relational-modeling-and-schema-design
lessonAnchor: normalization-and-when-to-denormalize
lessonLabel: Normalization and when to denormalize
summary: First normal form means every column holds a single atomic value and every row is unique, with no repeating groups.
solutions:
  - question: "What is 1NF, in one or two sentences?"
    answer: "1NF is the normal form where every column holds one atomic value, every row is unique, and no column stores a repeating group. A list of items in one cell or item_1, item_2, item_3 columns violates it."
  - question: "Why does 1NF exist? What problem does it solve?"
    answer: "It exists to remove repeating groups that force the application to parse cells, block foreign keys, and create update anomalies. Without it, the same item can be stored as text, an array, or numbered columns in different rows."
  - question: "How does 1NF work internally?"
    answer: "It splits a repeating group into a child table with one row per value, keeping a primary key on the parent and a foreign key on the child. Each cell then holds one value, so the database can enforce types, constraints, and joins."
  - question: "When would you use 1NF, and when would you avoid it?"
    answer: "Use it when a column holds a list or numbered columns that you need to filter, join, or constrain. Avoid forcing it when a document is truly opaque and always read as a whole, but do not use JSONB just to avoid schema design."
  - question: "What trade-offs does 1NF introduce in production?"
    answer: "The cost is an extra table and a join on reads. The join can fan out for large orders, so index the child foreign key, paginate lines, and load them in one batched query instead of N+1."
  - question: "What are common mistakes or misconceptions about 1NF?"
    answer: "A common mistake is thinking 1NF means no duplicate rows; uniqueness is a separate constraint. Another is keeping comma-separated values or JSON arrays and then discovering you need constraints and joins."
  - question: "Describe a production scenario involving 1NF and how you would handle it."
    answer: "An orders table stores items as a comma-separated string. Searching for a product or enforcing a foreign key is impossible, and a rename corrupts history. Split items into order_items with product_id, quantity, and a purchase-time price, then join on order_id."
---

## In one sentence

A table is in **first normal form (1NF)** when every column contains one atomic value, every row has a primary key, and there are no repeating groups.

## The rule

1NF is about the *shape* of a row, not about dependencies between columns. It answers one question: can a single cell contain more than one value?

- Each column stores one value of one type.
- No column stores a list, array, or comma-separated set that the application has to split.
- Repeating groups such as `phone_1`, `phone_2`, `phone_3` become rows in a related table.
- Each row is uniquely identifiable, usually by a primary key.

## Example: a table that violates 1NF

```text
order_id | customer | items
---------|----------|-------------------------
1        | Ada      | keyboard, mouse
2        | Grace    | monitor
```

`items` holds a list. Searching for a product, counting sales, or joining to `products` requires parsing text in the application. The table also cannot enforce a foreign key on an arbitrary string.

The same violation appears as repeating columns:

```text
order_id | item_1   | item_2 | item_3
---------|----------|--------|--------
1        | keyboard | mouse  | NULL
```

Adding a fourth item means changing the schema. That is a repeating group.

## Why arrays and JSON are not a free pass

A PostgreSQL `text[]` or `jsonb` column is technically one value, but it still stores a collection. If you only read the document as a whole, that can be a reasonable design. If you filter, join, aggregate, or enforce constraints on the elements, 1NF is telling you to model them as rows.

## Fix it

Move the repeating group into a child table with one row per item:

```sql
CREATE TABLE orders (
  order_id bigint PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers (customer_id),
  placed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
  order_id bigint NOT NULL REFERENCES orders (order_id),
  line_no integer NOT NULL,
  product_id bigint NOT NULL REFERENCES products (product_id),
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price_minor integer NOT NULL,
  PRIMARY KEY (order_id, line_no)
);
```

`line_no` keeps the order line stable even if the same product appears twice, for example with different options or prices.

## Diagram: splitting a repeating group

```mermaid title="1NF split"
flowchart TD
  Bad[orders with an items list] --> Split[orders plus order_items]
  Split --> Atomic[Each column holds one atomic value]
  Atomic --> Two[Ready for 2NF]
```

## SQL example

```sql
-- Read one order with its lines.
SELECT o.order_id, o.placed_at, p.name, i.quantity, i.unit_price_minor
  FROM orders o
  JOIN order_items i ON i.order_id = o.order_id
  JOIN products p ON p.product_id = i.product_id
 WHERE o.order_id = $1
 ORDER BY i.line_no;
```

## Trade-offs and bottlenecks

| Decision | Strength | Cost |
| --- | --- | --- |
| Normalize to child rows | Constraints, joins, aggregation work | More tables and a join |
| Keep a JSONB array | One row per order | Hard to constrain and join |
| Store a price snapshot | Correct historical totals | Intentional duplication |
| Add a child-table index | Fast order reads | Write cost on inserts |

The common bottleneck is a one-to-many read: fetching an order with many lines can fan out rows. Index `order_items(order_id)` and paginate line items if an order can be large. Avoid N+1 queries by loading lines in one batched query.

## Common mistakes

- Thinking 1NF means "no duplicate rows"; uniqueness is a separate concern.
- Keeping comma-separated values because the UI renders them as a list.
- Moving a list into JSONB and then discovering you need to query inside it.
- Forgetting a primary key on the child table, which allows duplicate lines.

## Interview answer

1NF requires atomic columns and no repeating groups. A column that stores a list or a set of numbered columns violates it. The fix is a child table with one row per value, linked by the parent key. The trade-off is an extra join, which is usually cheaper than unenforceable string parsing and update anomalies.

## Related topics

- [Normalization](/topics/normalization)
- [2NF](/topics/2nf)
- [3NF](/topics/3nf)
- [Denormalization](/topics/denormalization)
