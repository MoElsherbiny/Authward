# Roadmap

What we are working on next. There are no fixed dates, because security reviews and conformance
work take as long as they take. For what ships today, see the [features](README.md#features).

## Planned

- [ ] An independent external security audit of `core`, `jwt`, `passkey`, `saml` and the plugins,
      with every serious finding fixed and published
- [ ] Live end-to-end verification across every built-in social provider
- [ ] Running the OpenID Foundation conformance suite against the provider in `@authward/jwt`
- [ ] Closing the remaining "Planned" rows in the [ASVS 5.0 checklist](docs/security/asvs.md)
- [ ] More starter templates for full-stack frameworks with real databases

## Good for the community

These make great standalone packages, and we are happy to help you build and list them:

- [Plugins we'd like to see](docs/community/plugin-ideas.md), such as wallet sign-in
- [Adapters](docs/guides/community-adapter.md) for databases we don't cover
- Additional UI locales beyond the six built-in languages (`en`, `ar`, `de`, `es`, `fr`, `pt`)

## Not planned

- A hosted service, or a paid edition of these packages
- CommonJS builds. Node.js 22+ can `require()` these ES modules ([why](docs/adr/0003-esm-only.md))

## Suggest something

Start a [discussion in Ideas](https://github.com/MoElsherbiny/Authward/discussions/categories/ideas).
Tell us the problem you have, not only the feature you want. Reactions on an idea help us prioritize.
