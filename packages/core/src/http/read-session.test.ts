import { describe, expect, it } from 'vitest'
import { addSessionCookies } from './read-session'

const cookies = ['s=renewed; Path=/', 'd=copy; Path=/']

describe('addSessionCookies', () => {
  it('adds the cookies next to the ones already set', () => {
    const response = new Response('hi', { headers: { 'set-cookie': 'lang=ar' } })
    const result = addSessionCookies(response, cookies)
    expect(result).toBe(response)
    expect(result.headers.getSetCookie()).toEqual(['lang=ar', ...cookies])
  })

  it('keeps the value the page set itself', () => {
    const response = new Response(null, { headers: { 'set-cookie': 's=; Max-Age=0; Path=/' } })
    const lines = addSessionCookies(response, cookies).headers.getSetCookie()
    expect(lines).toEqual(['s=; Max-Age=0; Path=/', 'd=copy; Path=/'])
  })

  it('copies a response whose headers are fixed', async () => {
    const redirect = Response.redirect('https://app.test/next', 303)
    const result = addSessionCookies(redirect, cookies)
    expect(result.status).toBe(303)
    expect(result.headers.get('location')).toBe('https://app.test/next')
    expect(result.headers.getSetCookie()).toEqual(cookies)
  })
})
