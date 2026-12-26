import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http'
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing'
import { type Provider, REQUEST } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { authInterceptor, provideAuthward } from '../src'
import { fakeClient, pageRequest } from './fake'

function setup(extra: Provider[] = []): { http: HttpClient; backend: HttpTestingController } {
  TestBed.configureTestingModule({
    providers: [
      ...extra,
      provideHttpClient(withInterceptors([authInterceptor])),
      provideHttpClientTesting(),
      provideAuthward({
        client: fakeClient('signed-out'),
        credentialOrigins: ['https://api.example/'],
      }),
    ],
  })
  return { http: TestBed.inject(HttpClient), backend: TestBed.inject(HttpTestingController) }
}

function sent(url: string): { withCredentials: boolean; cookie: string | null } {
  const { http, backend } = {
    http: TestBed.inject(HttpClient),
    backend: TestBed.inject(HttpTestingController),
  }
  http.get(url).subscribe()
  const request = backend.expectOne(url).request
  return { withCredentials: request.withCredentials, cookie: request.headers.get('cookie') }
}

afterEach(() => TestBed.resetTestingModule())

describe('authInterceptor in the browser', () => {
  it.each([
    ['/api/todos', false],
    ['https://api.example/todos', true],
    ['https://tracker.example/pixel', false],
    ['//api.example.evil.com/x', false],
  ])('%s gets withCredentials %s', (url, expected) => {
    // Arrange
    setup()
    // Act
    const result = sent(url)
    // Assert
    expect(result).toEqual({ withCredentials: expected, cookie: null })
  })
})

describe('authInterceptor while rendering on the server', () => {
  const page: Provider = {
    provide: REQUEST,
    useValue: pageRequest('ag.session=abc'),
  }

  it('forwards the page cookie to the app and listed origins only', () => {
    // Arrange
    setup([page])
    // Act
    const own = sent('/api/todos')
    const listed = sent('https://api.example/todos')
    const other = sent('https://tracker.example/pixel')
    const sneaky = sent('/\\tracker.example/pixel')
    // Assert
    expect(own.cookie).toBe('ag.session=abc')
    expect(listed).toEqual({ withCredentials: true, cookie: 'ag.session=abc' })
    expect(other).toEqual({ withCredentials: false, cookie: null })
    expect(sneaky).toEqual({ withCredentials: false, cookie: null })
  })
})
