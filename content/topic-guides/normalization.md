---
topic: normalization
title: Normalization
lesson: relational-modeling-and-schema-design
lessonAnchor: normalization-and-when-to-denormalize
lessonLabel: Normalization and when to denormalize
summary: Why relational schemas split data into related tables, how 1NF through 3NF get there, and when denormalization is the right trade.
solutions:
  - question: "What is Normalization, in one or two sentences?"
    answer: "Normalization is the process of organizing tables so each fact is stored once, removing redundancy that causes insert, update, and delete anomalies."
  - question: "Why does Normalization exist? What problem does it solve?"
    answer: "Without it, the same fact is repeated across rows. A customer address in every order can drift, and deleting the last order can erase the only product record."
  - question: "How does Normalization work internally?"
    answer: "Apply 1NF for atomic columns and no repeating groups, 2NF to remove partial dependencies on composite keys, and 3NF to remove transitive dependencies between non-key columns."
  - question: "When would you use Normalization, and when would you avoid it?"
    answer: "Use it for transactional schemas where correctness and update consistency matter. Avoid maximal normalization when a measured hot read path needs denormalization, but keep an explicit refresh owner."
  - question: "What trade-offs does Normalization introduce in production?"
    answer: "Normalization reduces anomalies but adds joins. The cost shows up as join fan-out on read-heavy paths; fix it with indexes, projections, pagination, or a read model rather than collapsing every table."
  - question: "What are common mistakes or misconceptions about Normalization?"
    answer: "A common mistake is treating normalization as a goal by itself, denormalizing without refresh logic, confusing it with partitioning or sharding, or using JSONB to avoid schema design and later needing constraints and joins."
  - question: "Describe a production scenario involving Normalization and how you would handle it."
    answer: "A wide orders table repeats customer, product, and department data. Split customers, products, orders, and order_items, keep the purchase-time price on the line, and denormalize a reporting view if joins become the measured bottleneck."
---

## What normalization is

Normalization is the process of organizing columns and tables so that each fact is stored once. It removes redundancy that causes insert, update, and delete anomalies. The first three normal forms are the practical baseline for transactional schemas.

## The anomalies it removes

| Anomaly | What happens without normalization | Example |
| --- | --- | --- |
| Insert | You cannot add a fact without inventing unrelated data | Adding a product requires a fake order |
| Update | The same fact is stored in many rows and drifts | A customer address changes in some orders only |
| Delete | Deleting one fact destroys another | Deleting the last order deletes the only product record |

## Worked example: one wide table to 3NF

Start with a single table that repeats customer, product, and department data on every row:

```sql
CREATE TABLE orders_wide (
  order_id bigint,
  customer_name text,
  customer_email text,
  product_name text,
  product_category text,
  quantity integer,
  department_name text
);
```

1. **1NF** makes every column atomic. A repeating group such as `items text[]` or `item_1`, `item_2`, `item_3` becomes rows in a child table.
2. **2NF** removes partial dependencies. With a composite key such as `(order_id, product_id)`, `product_name` depends only on `product_id`, so it moves to `products`.
3. **3NF** removes transitive dependencies. `department_name` depends on `department_id`, not directly on the employee, so it moves to `departments`.

## Diagram: normal forms

```mermaid title="Normalization progression"
flowchart LR
  Raw[One wide table] --> One[1NF atomic columns]
  One --> Two[2NF no partial dependencies]
  Two --> Three[3NF no transitive dependencies]
  Three --> Query[Query patterns and indexes]
  Query --> Denorm[Denormalize hot read paths]
```

Each step trades redundancy for joins. The goal is not maximum normalization; it is a schema where every fact has one owner and the query paths are still fast.

## SQL after 3NF

```sql
CREATE TABLE customers (
  customer_id bigint PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE
);

CREATE TABLE products (
  product_id bigint PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL
);

CREATE TABLE orders (
  order_id bigint PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers (customer_id),
  placed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE order_items (
  order_id bigint NOT NULL REFERENCES orders (order_id),
  product_id bigint NOT NULL REFERENCES products (product_id),
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price_minor integer NOT NULL,
  PRIMARY KEY (order_id, product_id)
);
```

`unit_price_minor` stays on `order_items` on purpose. It is the price at purchase time, not the current product price, so it is a fact about the order line.

## Trade-offs and bottlenecks

| Decision | Strength | Cost |
| --- | --- | --- |
| Normalize to 3NF | One source of truth, fewer anomalies | More joins on read |
| Denormalize hot reads | Fewer joins, lower latency | Duplicate data and refresh logic |
| Store JSONB | Flexible document payloads | Hard to constrain, index, and join |
| Materialized view | Fast reporting | Staleness and refresh cost |

The main bottleneck after normalization is join fan-out. An order list that joins customers, products, and departments can multiply rows and become expensive at scale. Fix it with covering indexes, projections, pagination, and targeted denormalization, not by collapsing every table back into one.

## When to denormalize

- A read path is hot and joins are the measured bottleneck.
- The duplicated value changes rarely or can tolerate bounded staleness.
- You have an explicit refresh path such as a trigger, job, or event consumer.
- Reporting workloads can use a read model or warehouse instead of the transactional schema.

## Common mistakes

- Treating normalization as a goal by itself and ignoring query patterns.
- Denormalizing without an owner for refresh and invalidation.
- Confusing normalization with partitioning or sharding, which split rows rather than remove redundancy.
- Using JSONB to avoid schema design, then discovering you need constraints and joins later.

## Interview answer

Normalization stores each fact once. 1NF requires atomic columns, 2NF removes partial dependencies on a composite key, and 3NF removes transitive dependencies between non-key columns. The benefit is fewer insert, update, and delete anomalies. The cost is more joins, so production schemas normalize transactional data and selectively denormalize or cache measured hot read paths.

## Related topics

- [1NF](/topics/1nf)
- [2NF](/topics/2nf)
- [3NF](/topics/3nf)
- [Denormalization](/topics/denormalization)
