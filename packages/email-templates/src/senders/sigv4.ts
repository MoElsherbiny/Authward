const encoder = new TextEncoder()

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function sha256(value: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)))
}

async function hmac(key: ArrayBuffer | Uint8Array, value: string): Promise<ArrayBuffer> {
  const raw = new Uint8Array(key)
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    raw,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(value))
}

/** AWS credentials. Prefer short-lived ones with a session token. */
export interface AwsCredentials {
  readonly accessKeyId: string
  readonly secretAccessKey: string
  readonly sessionToken?: string | undefined
}

/** What to sign: a JSON POST to one AWS service endpoint. */
export interface SigningInput {
  readonly url: URL
  readonly body: string
  readonly region: string
  readonly service: string
  readonly credentials: AwsCredentials
  /** The signing time. */
  readonly now: Date
}

/** Signs a JSON POST with AWS Signature Version 4 and returns the headers to send. */
export async function signAwsRequest(input: SigningInput): Promise<Record<string, string>> {
  const amzDate = input.now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const day = amzDate.slice(0, 8)
  const payloadHash = await sha256(input.body)
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    host: input.url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  }
  if (input.credentials.sessionToken) {
    headers['x-amz-security-token'] = input.credentials.sessionToken
  }
  const names = Object.keys(headers).sort()
  const canonical = [
    'POST',
    input.url.pathname,
    '',
    ...names.map((name) => `${name}:${headers[name]}`),
    '',
    names.join(';'),
    payloadHash,
  ].join('\n')
  const scope = `${day}/${input.region}/${input.service}/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256(canonical)].join('\n')
  let key = await hmac(encoder.encode(`AWS4${input.credentials.secretAccessKey}`), day)
  for (const part of [input.region, input.service, 'aws4_request']) key = await hmac(key, part)
  const signature = hex(await hmac(key, toSign))
  const { host: _host, ...sent } = headers
  return {
    ...sent,
    authorization: `AWS4-HMAC-SHA256 Credential=${input.credentials.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`,
  }
}
