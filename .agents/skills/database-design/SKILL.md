---
name: database-design
description: Plan and implement a school-scoped PostgreSQL schema change.
---

# Plan and implement a school-scoped PostgreSQL schema change

1. Read packages/database/migrations in order. Identify record ownership, cardinality, business identifiers, retention needs and how existing rows get valid values.
2. Append a numbered migration. Use a school_id composite key for school records and carry it through each foreign key. Define check constraints, indexes for the actual query, forced RLS and minimal grants. Avoid table-owner runtime connections.
3. Test a fresh database and an upgrade from prior migrations. Include a duplicate, a foreign reference and an omitted transaction context. Record impact on locks and any repair plan.
