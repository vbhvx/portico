import { describe, expect, it } from 'vitest'
import { canonicalPattern, normalizePath, parsePattern, PatternError, routesConflict } from '@/core/pattern'
import { Router } from '@/core/router'

const r = (id: string, pathPattern: string, methods = ['GET'], host: string | null = null) => ({ id, pathPattern, methods, host })

describe('pattern grammar', () => {
  it('parses literals, params and a trailing wildcard', () => {
    expect(parsePattern('/v1/orders/{id}/*').map((s) => s.kind)).toEqual(['lit', 'lit', 'param', 'wild'])
    expect(parsePattern('/')).toEqual([])
    expect(parsePattern('/a/b/')).toHaveLength(2)
  })
  it.each(['v1', '/a//b', '/a/*/b', '/a/{id}/{id}', '/a/b c', '/a/{Id}', '/a/{}'])('rejects %s', (p) => {
    expect(() => parsePattern(p)).toThrow(PatternError)
  })
  it('detects ambiguous routes regardless of parameter names', () => {
    expect(canonicalPattern('/v1/{a}/x')).toBe(canonicalPattern('/v1/{b}/x'))
    expect(routesConflict(r('1', '/v1/{a}'), r('2', '/v1/{b}'))).toBe(true)
    expect(routesConflict(r('1', '/v1/{a}'), r('2', '/v1/orders'))).toBe(false)
    expect(routesConflict(r('1', '/v1/{a}', ['GET']), r('2', '/v1/{b}', ['POST']))).toBe(false)
    expect(routesConflict(r('1', '/v1/x', ['GET'], 'a.com'), r('2', '/v1/x', ['GET'], null))).toBe(false)
  })
  it('refuses traversal and double slashes', () => {
    for (const p of ['/a/../b', '/a//b', '/a/%2e%2e/b', '/a/%2F/b', '/a\\b']) expect(normalizePath(p)).toBeNull()
    expect(normalizePath('/a/b/')).toBe('/a/b')
    expect(normalizePath('/')).toBe('/')
  })
})

describe('router specificity', () => {
  const router = new Router([r('exact', '/v1/orders/recent'), r('param', '/v1/orders/{id}'), r('wild', '/v1/orders/*'), r('root', '/*'), r('post', '/v1/orders/{id}', ['POST']), r('host', '/v1/orders/{id}', ['GET'], 'api.example.com')])
  it('prefers exact over param over wildcard', () => {
    expect(router.match(null, 'GET', '/v1/orders/recent')?.route.id).toBe('exact')
    expect(router.match(null, 'GET', '/v1/orders/42')?.route.id).toBe('param')
    expect(router.match(null, 'GET', '/v1/orders/42/items')?.route.id).toBe('wild')
    expect(router.match(null, 'GET', '/v1/orders')?.route.id).toBe('wild')
    expect(router.match(null, 'GET', '/other')?.route.id).toBe('root')
  })
  it('respects methods and hosts', () => {
    expect(router.match(null, 'POST', '/v1/orders/42')?.route.id).toBe('post')
    expect(router.match(null, 'DELETE', '/v1/orders/42')).toBeNull()
    expect(router.match('api.example.com', 'GET', '/v1/orders/42')?.route.id).toBe('host')
    expect(router.match('other.example.com', 'GET', '/v1/orders/42')?.route.id).toBe('param')
  })
  it('backtracks out of a literal branch that dead-ends', () => {
    const rt = new Router([r('a', '/a/b/c'), r('w', '/a/*')])
    expect(rt.match(null, 'GET', '/a/b/x')?.route.id).toBe('w')
  })
  it('returns null when nothing matches', () => {
    expect(new Router([r('a', '/a')]).match(null, 'GET', '/b')).toBeNull()
  })
})
