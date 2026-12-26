/** Adds extra members to the client proxy without breaking its nested paths. */
export function withExtras<C extends object, X extends object>(client: C, extras: X): C & X {
  return new Proxy(client, {
    get(target, key, receiver) {
      return key in extras ? extras[key as keyof X] : Reflect.get(target, key, receiver)
    },
  }) as C & X
}
