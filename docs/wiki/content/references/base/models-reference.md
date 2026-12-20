---
title: Models Full Reference
description: Hub for the model reference pages on the model decorator, entities, ModelFactory, hidden properties, enrichers and types
difficulty: intermediate
---

# Models Full Reference

The exhaustive reference for models is split by question. For an introduction and the common tasks, start with the [Models overview](/references/base/models).

| Page | Read it for |
|---|---|
| [Decorators and entities](/references/base/models-reference/decorators-and-entities) | `@model` options, entity classes, row scope, virtual columns |
| [Model factory](/references/base/models-reference/model-factory) | `defineEntity`, `one`, `many`, definition patterns |
| [Hidden properties](/references/base/models-reference/hidden-properties) | What `properties.hidden` excludes, and where it applies |
| [Enrichers](/references/base/models-reference/enrichers) | Id, timestamp, audit, principal and data-type columns |
| [Types and utilities](/references/base/models-reference/types-and-utilities) | Table types, unique keys, entity ids, OpenAPI helpers |

## ModelFactory.defineEntity

<!-- anchor kept: frozen changelog links -->

`ModelFactory.defineEntity` builds an entity class from a Drizzle table. See [Model factory](/references/base/models-reference/model-factory).

## Options

The `@model` options table is in [Decorators and entities](/references/base/models-reference/decorators-and-entities#options).

## Virtual columns

Server-computed columns are documented in [Decorators and entities](/references/base/models-reference/decorators-and-entities#virtual-columns).

## How one finds its columns

See [How `one` finds its columns](/references/base/models-reference/model-factory#how-one-finds-its-columns).

## Pairing the inverse side

See [Pairing the inverse side](/references/base/models-reference/model-factory#pairing-the-inverse-side).

## Definition patterns

See [Definition patterns](/references/base/models-reference/model-factory#definition-patterns).

## Hidden properties

See [Hidden properties](/references/base/models-reference/hidden-properties).

## Schema enrichers

See [Enrichers](/references/base/models-reference/enrichers).

## Default filter

See [Default Filter](/references/base/filter-system/default-filter).

## See also

- [Models overview](/references/base/models): introduction and common tasks
- [Tutorial](/guides/core-concepts/persistent/models): creating models step by step
- [Repositories](/references/base/repositories/): the data access layer
- [Relations](/references/base/repositories/relations): model relationships
- [Filter System](/references/base/filter-system/): querying models
- [Connectors](/references/base/connectors): the base-vs-connector architecture
