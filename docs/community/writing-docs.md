# Writing documentation

Good docs are part of every change. This page says how ours are written, so that a page by a new
contributor reads like the rest. Fixing a typo or an unclear sentence is a welcome first
contribution, and needs no issue.

## Pick the kind of page

Each page does one job. If a page starts doing two, split it and link the parts.

| Kind        | Answers                    | Where it goes                          | Shape                                            |
| ----------- | -------------------------- | -------------------------------------- | ------------------------------------------------ |
| Tutorial    | "Show me from the start"   | `docs/getting-started.md`              | Numbered steps that always work, one path only   |
| Guide       | "How do I do X?"           | `docs/guides/`                         | The goal, what you need, the steps, how to check |
| Feature     | "What does this part do?"  | `docs/api/`                            | What it is, a minimal example, use, options      |
| Reference   | "What exactly is the type" | `docs/reference/`                      | Generated from JSDoc. Change the JSDoc           |
| Explanation | "Why is it like this?"     | `docs/ARCHITECTURE.md` and `docs/adr/` | The problem, the decision, what it costs         |

## A feature page

In this order, leaving out what doesn't apply:

1. **One or two sentences** that say what it does and when you would want it.
2. **A minimal example** that works when copied, with its imports.
3. **What else to do** to turn it on, such as creating its tables or adding its
   client half.
4. **How to use it**, one task per heading, the most common first.
5. **Options**, in a table with the default of each.
6. **Security notes and limits**: what it protects against, and what it doesn't.
7. **Related pages**, when the reader has an obvious next step.

## A package README

People read it on npm, so it has to stand alone. Use the headings `Install`, `Quick start`,
`What's included`, `Documentation` and `License`. Links must start with `https://`, because relative
ones break on npm. The README is also the source of the package's agent skill.

## Style

- Write to the reader as "you", in the present tense, in short sentences.
- Say what happens, not that it is easy, simple, powerful or robust.
- Lead with what most people need. Put the rare case after it.
- Explain a term the first time it appears, or link to the page that does.
- Use sentence case for headings, and make each one say what is under it.
- Name the exact option, error code, file or command, in backticks.
- Keep a table cell to a sentence. When it needs more, use a list or a heading.
- Say plainly what is not supported or not tested.
- Don't write about the past or the plan ("now", "new", "coming soon"). A page describes the code next
  to it. Plans go in [ROADMAP.md](../../ROADMAP.md).
- Never put a real secret, token or person's address in an example. Use `example.com`.

## Code samples

Every `ts` and `tsx` block is compiled against the real packages. To check yours:

```bash
pnpm build
pnpm check:samples     # do the samples compile?
pnpm check:reference   # do the names and links to the reference exist?
```

Prefer a sample that shows real use over one that lists every option. If a sample needs a name that
isn't defined in it, say in a comment what it is.

## After you edit

| You changed                              | Run                   |
| ---------------------------------------- | --------------------- |
| JSDoc of an export, option or event      | `pnpm reference:sync` |
| A package README or a page in `docs/api` | `pnpm skills:sync`    |
| A link, or the name of a file or heading | `pnpm check:links`    |

Files under `docs/reference/` (except `errors.md`) and `packages/*/skill/` are generated, so an edit
there is overwritten.
