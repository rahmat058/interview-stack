---
topic: 3nf
title: 3NF
summary: Third normal form removes transitive dependencies so non-key columns depend only on the key, not on other non-key columns.
---

## In one sentence

A table is in **third normal form (3NF)** when it is in 2NF and every non-key column depends **directly** on the primary key, not on another non-key column.

## The rule

A transitive dependency looks like this: `employee_id -> department_id -> department_name`. The department name is determined by the employee's department, not directly by the employee. Keeping it in `employees` duplicates the same department data on every employee row.

- The table is in 2NF.
- No non-key attribute determines another non-key attribute.
- Every non-key attribute depends only on the key.

## Example: a table that violates 3NF

```sql
CREATE TABLE employees_bad (
  employee_id bigint PRIMARY KEY,
  name text NOT NULL,
  department_id bigint NOT NULL,
  department_name text NOT NULL,
  department_head text NOT NULL
);
```

`department_name` and `department_head` depend on `department_id`. If the department is renamed, every employee row must be updated. Miss one row and the database now disagrees with itself.

## Fix it

```sql
CREATE TABLE departments (
  department_id bigint PRIMARY KEY,
  name text NOT NULL,
  head_employee_id bigint
);

CREATE TABLE employees (
  employee_id bigint PRIMARY KEY,
  name text NOT NULL,
  department_id bigint NOT NULL REFERENCES departments (department_id)
);
```

The department facts now have one owner. Employees reference the department by key.

## Diagram: transitive dependency

```mermaid title="Transitive dependency"
flowchart LR
  Employee[employee_id] --> DeptId[department_id]
  DeptId --> DeptName[department_name]
  DeptId --> DeptHead[department_head]
```

`department_name` and `department_head` do not depend on `employee_id` directly. They depend on `department_id`, which is a non-key column in the original table.

## SQL example

```sql
SELECT e.employee_id, e.name, d.name AS department, d.head_employee_id
  FROM employees e
  JOIN departments d ON d.department_id = e.department_id
 WHERE e.employee_id = $1;
```

## Trade-offs and bottlenecks

| Decision | Strength | Cost |
| --- | --- | --- |
| Move lookup data | One owner, no drift | Extra join |
| Keep a denormalized copy | Faster reads | Refresh and invalidation |
| Materialized view | Fast reporting | Staleness |
| Cache lookups | Cheap joins in practice | Cache invalidation |

The join is usually a small lookup-table lookup, so it is cheap and easy to cache. The bottleneck appears in large reports that join many dimensions. Use a read model, materialized view, or warehouse for analytics rather than denormalizing the transactional tables by hand.

## Common mistakes

- Denormalizing a copy without a trigger, job, or event that keeps it fresh.
- Over-normalizing tiny lookup tables with only a code and a label when an enum is simpler.
- Confusing 3NF with BCNF; BCNF also handles certain overlapping candidate keys.
- Forgetting to index the foreign key used by the join.

## Interview answer

3NF is 2NF plus no transitive dependency. Every non-key column must depend on the key, the whole key, and nothing but the key. If `department_name` depends on `department_id` rather than directly on `employee_id`, it belongs in `departments`. The benefit is one source of truth; the cost is an extra join, which is usually a cheap indexed lookup.

## Related topics

- [Normalization](/topics/normalization)
- [1NF](/topics/1nf)
- [2NF](/topics/2nf)
- [Denormalization](/topics/denormalization)
