@AGENTS.md

## Claude-specific workflow notes

- Treat [AGENTS.md](AGENTS.md) as the single source of truth for all invariants, commands,
  architecture, and release rules. Do not duplicate or diverge from it.
- Before editing a package, run targeted tests (`pnpm --filter @authward/<pkg> test`) to
  confirm the baseline, write a failing test first (TDD), then run `pnpm check` before handing
  off.
- Never hand-edit generated outputs (`docs/reference/{api,options,endpoints,events,error-index,compatibility}.md`,
  `packages/*/skill/**`, `packages/*/jsr.json`); edit their sources and run the corresponding
  `*:sync` script.
- On Windows PowerShell 5.1, separate commands with `;` and check `$LASTEXITCODE` instead of
  using `&&`.
