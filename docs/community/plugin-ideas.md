# Plugins we'd like to see

These are not part of Authward, and would make good community packages. Start from
[Build a plugin](../guides/build-a-plugin.md), ask for help in the **Plugins and adapters** category
of [Discussions](https://github.com/MoElsherbiny/Authward/discussions), and show the result in **Show and tell**.

## Wallet sign-in

"Sign-In with Ethereum" ([EIP-4361](https://eips.ethereum.org/EIPS/eip-4361)): the server hands out a
nonce, the wallet signs a short text message that contains it, and the server checks both. The
message is what the user agreed to, so almost all of the security is in reading it strictly.

A plugin needs two endpoints:

1. `POST /wallet/nonce` answers a fresh nonce.
2. `POST /sign-in/wallet` takes the message and the signature, makes every check below, finds or
   creates the user, and ends with `completeSignIn(ctx, user, 'wallet')`. Never create the session
   yourself: `completeSignIn` is what runs two-factor, risk checks, bans and events.

### What to check

Parse the message with a parser that follows the grammar of the EIP, and refuse anything it doesn't
read completely. Then compare each field with what the server expects, never with what the request
says about itself.

| Field                                        | Check                                                                 |
| -------------------------------------------- | --------------------------------------------------------------------- |
| `domain`, and the scheme when there is one   | Exactly a host, with its port, from the plugin's own settings         |
| `uri`                                        | An address on one of your trusted origins                             |
| `version`                                    | `1`                                                                   |
| `nonce`                                      | One this server made, for this browser, not used yet                  |
| `issued-at`, `expiration-time`, `not-before` | Issued in the last few minutes, not expired, and not before its start |
| `chain-id`                                   | On the list of chains the plugin was set up with                      |
| `address`                                    | A valid address                                                       |
| The signature                                | Made by `address` over the exact text that was parsed                 |

More about the ones that are easy to get wrong:

- **`domain`:** never compare with the `Host` header. Without this check, another site can pass on a
  message signed there.
- **`nonce`:** make it with `randomString(32)`, because the EIP allows only letters and digits, so the
  tokens of `issueToken` don't fit. Let it live a few minutes at most, and tie it with a cookie to the
  browser that asked for it. Store its `keyedHash`. To use it, delete the row, and go on only when that
  delete removed it, so two requests can't both win.
- **Times:** use `ctx.context.now()`, with a little room for clocks that differ. `expiration-time` and
  `not-before` are optional in a message.
- **`address`:** check the EIP-55 checksum when it has mixed case, then store one form of it.

There are two kinds of signature, and a plugin should handle both:

- **Ordinary accounts** sign with a key. Recover the address from the signature over the
  [ERC-191](https://eips.ethereum.org/EIPS/eip-191) form of the message, and compare it with
  `address`.
- **Contract wallets**, such as a Safe or a passkey wallet, have no key of their own. Call
  `isValidSignature(hash, signature)` on the contract
  ([ERC-1271](https://eips.ethereum.org/EIPS/eip-1271)), on the chain that `chain-id` names, and
  accept only the answer `0x1626ba7e`. The RPC address comes from your settings, never from the
  request. When the call fails, refuse the sign-in. A wallet that isn't deployed yet needs
  [ERC-6492](https://eips.ethereum.org/EIPS/eip-6492).

Use a maintained library, such as viem, for the hashing, recovery and contract calls.

### What the user looks like

A wallet proves an address, and nothing else:

- **The wallet is an `account` row**, not a field someone can edit: `providerId: 'wallet'` and an
  `accountId` that holds the chain and the address, such as `eip155:1:0xab…`. The pair is unique in the
  database. Keep the chain in it, because a contract wallet at the same address on another chain can
  belong to someone else. To let ordinary accounts use one login on every chain, do it only for
  addresses that signed with a key.
- **There is no email.** `user.email` is required and unique, so store a random placeholder on a
  domain that can't receive mail, as the `anonymous` plugin does with
  `<random>@anonymous.invalid`, and leave `emailVerified` false. Don't put the wallet's address in it.
  Your email sender should skip such addresses.
- **Never join a wallet to an existing user by an email** the browser sends. A signed-in user adds a
  wallet with a signature and a recent sign-in: call `requireRecentIdentity` from
  `@authward/core` first, as `phoneNumber` does.
- **An ENS name or picture is only for show.** It can be sold or changed, so it never decides who
  someone is.
- **A lost wallet is a lost account** unless there is another way in. Ask for a passkey or a verified
  email soon after the first sign-in.

### Tests to write

Refuse each of these: a message for another domain, a nonce used twice (also by two requests at the
same moment), a nonce from another browser, an expired message, a chain that isn't on the list, a
signature by another address, a changed message, and a contract that answers anything but the magic
value.
