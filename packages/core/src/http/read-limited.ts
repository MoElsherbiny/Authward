/** Reads a body as text, up to a size limit. @returns `null` when it is larger */
export async function readTextLimited(
  source: Pick<Request | Response, 'body' | 'headers'>,
  limit: number,
): Promise<string | null> {
  if (Number(source.headers.get('content-length') ?? Number.NaN) > limit) return null
  if (!source.body) return ''
  const reader = source.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
}
