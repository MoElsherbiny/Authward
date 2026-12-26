# 0005: Databases plug in through one small adapter interface

- Status: Accepted
- Date: 2026-12-20

## Context

Developers already have a database and an ORM. Authward must store users, sessions,
accounts and verification tokens in it, not in a hosted service.

## Decision

Core describes its data as a schema description (models, fields, indexes, references).
Adapters implement one small interface: `create`, `findOne`, `findMany`, `update`,
`updateMany`, `delete`, `deleteMany`, `count` and a transaction hook. Every adapter must
pass the shared test suite in `@authward/test-utils`. Queries are always parameterized.

## Consequences

Community adapters are easy to write and verify. Features that need complex queries must
express them through this interface or a plugin-specific extension.
