# Architecture decision records

An architecture decision record (ADR) explains one choice that shaped the code: the context, what was
decided and what it costs. Read one when you wonder why something is the way it is, or before you
propose to change it.

A record describes the day it was written, and its decision is never rewritten. A later change is added
to the record with its date, or made in a new record that replaces it. For how things work today, read
[Architecture](../ARCHITECTURE.md). Numbers 0007 and 0010 were retired and omitted.

| Number                                                      | Decision                                               | Status                                                                      |
| ----------------------------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------- |
| [0001](0001-record-decisions.md)                            | Record architecture decisions                          | Accepted                                                                    |
| [0002](0002-web-standards-only.md)                          | Core uses Web standard APIs only                       | Accepted                                                                    |
| [0003](0003-esm-only.md)                                    | Ship ES modules only (amended: subpath exports)        | Accepted (Amended 2026-12-23)                                               |
| [0004](0004-plugin-model.md)                                | Features are built as plugins (amended: OAuth, errors) | Accepted (Amended 2026-12-23)                                               |
| [0005](0005-adapter-model.md)                               | Databases plug in through one small adapter interface  | Accepted                                                                    |
| [0006](0006-monorepo-tooling.md)                            | pnpm, Turborepo, Biome, Vitest and tsdown              | Accepted                                                                    |
| [0008](0008-one-pipeline-for-http-and-api.md)               | HTTP and `auth.api` share one pipeline (amended)       | Accepted (Amended 2026-12-23)                                               |
| [0009](0009-sessions-cookies-and-csrf.md)                   | Sessions, cookies and CSRF                             | Accepted, with later changes                                                |
| [0011](0011-passwords-and-single-use-tokens.md)             | Passwords and single-use tokens                        | Accepted, hashing settings changed by [0014](0014-password-hashing-cost.md) |
| [0012](0012-sign-in-gate-and-risk-scoring.md)               | The sign-in gate and risk scoring                      | Accepted                                                                    |
| [0013](0013-oauth-state-and-account-linking.md)             | OAuth state and account linking                        | Accepted                                                                    |
| [0014](0014-password-hashing-cost.md)                       | Password hashing cost                                  | Accepted                                                                    |
| [0015](0015-headless-ui-and-framework-parity.md)            | Headless UI core and 6-framework parity                | Accepted                                                                    |
| [0016](0016-agent-skills-and-source-generated-reference.md) | AI agent skills and source-generated reference docs    | Accepted                                                                    |
| [0017](0017-supply-chain-and-dual-ci.md)                    | Supply-chain hardening and dual CI                     | Accepted                                                                    |

## Adding a record

Write one when a change shapes the public API, the package layout or security, and the reason won't be
clear from the code.

1. Copy the newest record and give it the next number, such as `0018-short-title.md`.
2. Fill in `Status`, `Date`, and the headings `Context`, `Decision` and `Consequences`. Say what the
   decision costs, not only what it gives.
3. Add it to the table above, in the same pull request as the change.
4. If it replaces an older record, change that record's status to point to the new one.
