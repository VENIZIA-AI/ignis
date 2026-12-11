---
title: "An unknown query operator is refused"
description: "A misspelt operator in a where condition answers 400 instead of being compared as a value."
packages: ['@venizia/ignis-connectors']
migration:
  - id: unknown-query-operator-is-refused
    symbols: [FilterBuilder.toWhere]
    upgrade:
      before: |
        // compared the whole object as a value
        await repository.find({ filter: { where: { data: { in: 'north', zone: 2 } } } });
      after: |
        await repository.find({ filter: { where: { data: { eq: { in: 'north', zone: 2 } } } } });
    downgrade:
      steps:
        - "Drop the eq wrapper around the object."
---

# Changelog - 2026-12-11

## An unknown query operator is refused

<Badge type="info" text="Bug Fix" /> <Badge type="warning" text="Breaking Change" />

**In one line.** `{ id: { eqq: 1 } }` now answers a `400` that names `eqq` and `id`, instead of comparing `id` with the object.

## What changed

- **A misspelt operator is a `400`** on a relational column and on a JSON path, also inside `not`, `and` and `or`.
- **So is a mix**, such as `{ gt: 1, eqq: 2 }`, on every column.
- **A JSON or custom-type column still compares an object** that has no operator key: `{ data: { city: 'Hue' } }`.

## Who is affected

- **Clients that send a misspelt operator.** The request used to answer, usually with no rows, and now fails. Fix the operator name.
- **Code that compares a JSON column with an object whose keys include an operator name** such as `in`, `is` or `like`. Wrap the object in `eq`.
- **Everyone else.** No action needed.

## Breaking changes

> [!WARNING]
> A JSON column object that mixes operator names with other keys must be wrapped in `eq`.

**Before:**

```typescript
await repository.find({ filter: { where: { data: { in: 'north', zone: 2 } } } });
```

**After:**

```typescript
await repository.find({ filter: { where: { data: { eq: { in: 'north', zone: 2 } } } } });
```
