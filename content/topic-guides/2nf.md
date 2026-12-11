---
topic: 2nf
title: 2NF
lesson: relational-modeling-and-schema-design
lessonAnchor: normalization-and-when-to-denormalize
lessonLabel: Normalization and when to denormalize
summary: Second normal form is 1NF plus no partial dependency, so every non-key column depends on the whole composite key.
solutions:
  - question: "What is 2NF, in one or two sentences?"
    answer: "2NF is 1NF plus no partial dependency: every non-key column depends on the whole composite primary key, not just one part of it."
  - question: "Why does 2NF exist? What problem does it solve?"
    answer: "It removes anomalies where a value that depends on only one key column is repeated across rows. A product name stored on every order line can drift, while the quantity genuinely belongs to the order line."
  - question: "How does 2NF work internally?"
    answer: "For a composite key, test each non-key column against each key part. If a column is determined by one part alone, move it to a table keyed by that part and reference it with a foreign key."
  - question: "When would you use 2NF, and when would you avoid it?"
    answer: "Use it for join tables and line items with composite keys where descriptive attributes belong to one entity. Avoid splitting when the key is a single column, because 1NF already implies 2NF in that case."
  - question: "What trade-offs does 2NF introduce in production?"
    answer: "The split adds a join on reads. It is usually an indexed primary-key lookup, but reporting across many tables can become expensive; use a read model or warehouse for analytics."
  - question: "What are common mistakes or misconceptions about 2NF?"
    answer: "A common mistake is applying 2NF to a single-column key, moving historical values such as unit price to the product table, or forgetting the foreign key and index that keep the join fast."
  - question: "Describe a production scenario involving 2NF and how you would handle it."
    answer: "An order_items table stores product_name alongside the composite key order_id plus product_id. A product rename updates some rows and not others. Move product_name to products, keep unit_price_minor on the line as a purchase-time snapshot, and join on product_id."
---

## In one sentence

A table is in **second normal form (2NF)** when it is in 1NF and every non-key column depends on the **entire** primary key, not just part of it.

## The rule

2NF only changes anything when the primary key is composite. If the key is a single column, 1NF already implies 2NF because there is no "part of the key" to depend on.

- The table is in 1NF.
- Every non-key attribute is functionally dependent on the full primary key.
- No non-key attribute depends on only one column of a composite key.

## Example: a table that violates 2NF

```sql
CREATE TABLE order_items_bad (
  order_id bigint NOT NULL,
  product_id bigint NOT NULL,
  product_name text NOT NULL,
  quantity integer NOT NULL,
  PRIMARY KEY (order_id, product_id)
);
```

`product_name` depends on `product_id` alone. It does not need `order_id` to be determined. That is a **partial dependency**. The name is repeated on every order line and can drift if one row is updated and another is not.

## Fix it

Move the product facts to `products` and keep only the facts about the order line in `order_items`:

```sql
CREATE TABLE products (
  product_id bigint PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL
);

CREATE TABLE order_items (
  order_id bigint NOT NULL REFERENCES orders (order_id),
  product_id bigint NOT NULL REFERENCES products (product_id),
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price_minor integer NOT NULL,
  PRIMARY KEY (order_id, product_id)
);
```

`quantity` and `unit_price_minor` stay because they depend on the full key: the quantity is for this order and this product. `unit_price_minor` is the price at purchase time, so it is intentionally not the current product price.

## Diagram: partial dependency

```mermaid title="Partial dependency"
flowchart LR
  Key[order_id and product_id] --> Qty[quantity]
  Key --> Price[unit_price_minor]
  Product[product_id] --> Name[product_name]
```

`product_name` hangs off only one part of the key. Splitting it into `products` removes the partial dependency.

## SQL example

```sql
-- One product name, many order lines.
SELECT o.order_id, o.placed_at, p.name, i.quantity, i.unit_price_minor
  FROM orders o
  JOIN order_items i ON i.order_id = o.order_id
  JOIN products p ON p.product_id = i.product_id
 WHERE o.order_id = $1
 ORDER BY p.name;
```

## Trade-offs and bottlenecks

| Decision | Strength | Cost |
| --- | --- | --- |
| Split partial dependencies | One product name, no drift | Extra join |
| Keep a name copy | Faster reads | Update anomalies |
| Snapshot the price | Correct historical totals | Intentional duplication |
| Index the foreign key | Fast join | Write cost |

The join to `products` is the new cost. It is usually a primary-key lookup, so it is cheap and cacheable. The bottleneck appears when reporting joins many large tables; use a read model or warehouse for that workload instead of reintroducing duplicates into the transactional schema.

## Common mistakes

- Applying 2NF to a table with a single-column primary key and expecting a change.
- Moving `unit_price_minor` to `products`, which destroys the historical price.
- Confusing 2NF with 3NF; partial dependency is about part of the key, transitive dependency is about non-key columns.
- Splitting a table without adding the foreign key and index that make the join fast.

## Interview answer

2NF is 1NF plus no partial dependency. With a composite key, every non-key column must depend on the whole key. If `product_name` depends only on `product_id`, it belongs in `products`, not in `order_items`. The trade-off is an extra join in exchange for one source of truth and no update anomalies.

## Related topics

- [Normalization](/topics/normalization)
- [1NF](/topics/1nf)
- [3NF](/topics/3nf)
- [Denormalization](/topics/denormalization)
