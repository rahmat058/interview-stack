---
topic: 2nf
title: 2NF
summary: Second normal form is 1NF plus no partial dependency, so every non-key column depends on the whole composite key.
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
