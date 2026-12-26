# Security policy

Authward is an authentication library, so security reports get top priority.

## Reporting a problem

Please report security problems privately. Do not open a public issue or pull request.

- **Preferred:** Use GitHub's **Report a vulnerability** button on the Security tab of this
  repository (private vulnerability reporting, encrypted in transit and restricted to
  maintainers), or
- **Email:** send a report to **contact@buildwithsherbo.com** with `"Authward security"` in
  the subject. If you require PGP-encrypted email before sharing proof-of-concept details,
  send an initial notice requesting our current PGP public key fingerprint and we will reply
  with the key within 1 working day.

Include the package and version, what an attacker could do, and the smallest steps to
reproduce. You will get a reply within 3 working days, and a fix plan within 10.

## How fast we fix

Severity follows CVSS 4.0. These times start when we confirm the report, and they also
apply to a vulnerable dependency.

| Severity | Fix released within |
| -------- | ------------------- |
| Critical | 7 days              |
| High     | 14 days             |
| Medium   | 30 days             |
| Low      | Next minor release  |

## Supported versions

The latest minor release of the active major version receives all fixes and security patches, and
the previous major version receives security and critical fixes for 6 months after a new major
release. See [SUPPORT.md](./SUPPORT.md) for the full support matrix and runtime policy.

## How we handle a report

1. We confirm the problem and agree on a disclosure date with you.
2. We fix it in a private branch, with a regression test written first.
3. We release the fix, publish a GitHub security advisory with a CVE and credit you if you
   wish.
4. We add the case to the attack tests so it can't come back.

We will not take legal action against research done in good faith that follows this policy,
avoids other people's data and gives us time to fix the problem before it is made public.

## Our security baseline

Authward is checked against the OWASP cheat sheets and the OWASP
Application Security Verification Standard (ASVS).

- [ASVS 5.0 checklist](docs/security/asvs.md): every Level 1 and 2 requirement, with
  evidence.
- [Threat model](docs/security/threat-model.md): each flow's threats, controls and tests.
- [Supply chain](docs/security/supply-chain.md): dependency, secret and code scanning.
- [Incident runbooks](docs/security/runbooks.md): secret rotation, JWKS rotation, credential
  compromise containment, mass session revocation, and audit-log verification.

Secrets never appear in logs, errors or telemetry, and Authward sends no telemetry by
default. No checklist makes software unbreakable, so reports are always welcome.
