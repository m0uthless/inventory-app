import { describe, expect, it } from 'vitest'

import { loginUrlFor, returnPathOf } from './returnPath'

describe('returnPathOf', () => {
  it('usa state.from con path, query e hash', () => {
    expect(returnPathOf({ from: { pathname: '/m/rapportino/7/inventory/12', search: '?da=qr', hash: '#x' } })).toBe('/m/rapportino/7/inventory/12?da=qr#x')
  })

  it('senza state usa ?next= (sessione scaduta)', () => {
    expect(returnPathOf(null, '?next=%2Fm%2Frapportino%2F7%2Finventory%2F12%3Fda%3Dqr')).toBe('/m/rapportino/7/inventory/12?da=qr')
    expect(returnPathOf(undefined, '')).toBe('/')
  })

  it('state.from vince su next', () => {
    expect(returnPathOf({ from: { pathname: '/issues' } }, '?next=%2Fwiki')).toBe('/issues')
  })

  it('rifiuta destinazioni esterne o strane', () => {
    for (const next of ['//evil.com', 'https://evil.com', '/\\evil.com', 'javascript:alert(1)', 'evil.com', '/login', '/login?next=%2Fx', '/a\nb']) {
      expect(returnPathOf(null, `?next=${encodeURIComponent(next)}`)).toBe('/')
    }
    expect(returnPathOf({ from: { pathname: '//evil.com' } })).toBe('/')
  })
})

describe('loginUrlFor', () => {
  it('mette la pagina corrente in next', () => {
    expect(loginUrlFor({ pathname: '/m/rapportino/7/inventory/12', search: '?da=qr', hash: '' })).toBe('/login?next=%2Fm%2Frapportino%2F7%2Finventory%2F12%3Fda%3Dqr')
  })
  it('sul login o sulla home niente next', () => {
    expect(loginUrlFor({ pathname: '/login', search: '?next=%2Fx' })).toBe('/login')
    expect(loginUrlFor({ pathname: '/' })).toBe('/login')
  })
})
