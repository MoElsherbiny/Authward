<!--
Thank you for contributing! Small fixes don't need every box: delete what doesn't apply.
New here? CONTRIBUTING.md has the steps, and a draft pull request is a fine place to ask for help.
Never describe a security problem here. Report it privately, as SECURITY.md says.
-->

## What and why

<!-- What changes for users, and why. Link the issue: "Fixes #123". -->

## How I tested it

<!-- The tests you added or ran. For screens, add a picture. -->

## Checklist

- [ ] A test fails without this change and passes with it
- [ ] The docs say what the code now does, and I ran `pnpm reference:sync` and `pnpm skills:sync`
- [ ] I added a changeset (`pnpm changeset`), if a package changed
- [ ] `pnpm check` passes

If it touches sign-in, sessions, cookies, cryptography or a default setting:

- [ ] Input is checked, and a failure refuses the request
- [ ] No secret, token or email address reaches a log or an error message
- [ ] No message reveals whether an account exists
