# Governance

This page says who makes decisions in Authward and how you can become one of them. It is short because
the project is young, and it will change as more people join.

## Roles

| Role        | Who                                                   | What they do                                                                 |
| ----------- | ----------------------------------------------------- | ---------------------------------------------------------------------------- |
| User        | Anyone who uses Authward                              | Reports bugs, asks questions, suggests ideas                                 |
| Contributor | Anyone whose change was merged                        | Improves code, docs, translations or tests                                   |
| Reviewer    | A contributor whom a maintainer invited               | Reviews pull requests and sorts issues in the areas they know                |
| Maintainer  | [Mohamed Elsherbiny](https://github.com/MoElsherbiny) | Merges changes, handles security reports, makes releases, sets the direction |

## How decisions are made

- **Everyday changes** need one maintainer's approval and passing checks.
- **Larger changes**, such as a new public API, a changed default or a new package, start as an issue.
  Anyone can comment. A maintainer decides after giving people time to answer, and says why.
- **Decisions that shape the design** are written down as a [decision record](docs/adr/README.md).
- **When people disagree**, the maintainer decides. The safer option for the people signing in wins
  over the more convenient one.

Security fixes are the exception. They are prepared in private, as [SECURITY.md](SECURITY.md)
describes, and explained in public once the fix is out.

## Becoming a reviewer or maintainer

There is no quota and no form. A maintainer invites people who have sent good changes over a few
months, give kind and useful reviews, and take care with security. You can also say that you are
interested.

Reviewers and maintainers use two-factor sign-in on GitHub, and on npm when they can publish. Someone
who has been inactive for six months moves back to contributor, and is welcome to return.

## What stays fixed

- Authward is free under the [MIT licence](LICENSE), with no paid edition of these packages.
- It sends no telemetry unless you turn that on for your own systems.
- Releases come only from the public release workflow using npm OIDC trusted publishing, never
  from a maintainer's workstation.

## Changing this page

Open a pull request. It stays open for at least a week, so that people can comment.
