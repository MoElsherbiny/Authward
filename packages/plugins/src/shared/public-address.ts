/** The address checks live in core, so every package that calls out uses the same ones. */
export {
  checkHost,
  defaultResolveHost,
  dohAddresses,
  isPrivateAddress,
  type ResolveHost,
} from '@authward/core'
