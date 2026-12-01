import { describe, expect, it } from 'vitest'
import { nameInitials, userInitials } from '@shared/utils/initials'

describe('initials', () => {
  it('tiene solo lettere e cifre', () => {
    expect(nameInitials('Archie (root)')).toBe('AR')
    expect(userInitials({ first_name: 'Archie', last_name: '(root)', username: 'root' })).toBe('AR')
  })
  it('prime due parole o prima e ultima', () => {
    expect(nameInitials('Anna Maria Rossi')).toBe('AM')
    expect(nameInitials('Anna Maria Rossi', { pick: 'first-last' })).toBe('AR')
  })
  it('una parola, vuoto e fallback', () => {
    expect(nameInitials('mario')).toBe('M')
    expect(nameInitials('mario', { singleTwo: true })).toBe('MA')
    expect(nameInitials(null)).toBe('?')
    expect(userInitials({ username: 'zeta' })).toBe('Z')
    expect(userInitials(null, 'U')).toBe('U')
  })
})
