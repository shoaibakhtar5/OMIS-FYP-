import { describe, expect, it } from 'vitest'
import {
  hasErrors,
  isEmail,
  passwordChecks,
  validateLogin,
  validateRegistration,
  validateUserForm,
} from './validation'

describe('isEmail', () => {
  it.each(['ayesha@nexora.pk', ' bilal.ahmed@omis.test '])('accepts %s', (value) => {
    expect(isEmail(value)).toBe(true)
  })

  it.each(['', 'ayesha', 'ayesha@', '@nexora.pk', 'a b@nexora.pk'])('rejects "%s"', (value) => {
    expect(isEmail(value)).toBe(false)
  })
})

describe('validateLogin', () => {
  it('accepts a valid e-mail address and password', () => {
    expect(hasErrors(validateLogin({ email: 'ceo@omis.test', password: 'password1' }))).toBe(false)
  })

  it('requires both fields', () => {
    expect(validateLogin({ email: '', password: '' })).toEqual({
      email: 'Enter your e-mail address.',
      password: 'Enter your password.',
    })
  })
})

describe('password rules', () => {
  it('needs 8 characters, a letter and a digit', () => {
    expect(passwordChecks('abc').map((c) => c.ok)).toEqual([false, true, false])
    expect(passwordChecks('abcdefg1').every((c) => c.ok)).toBe(true)
  })

  it('reports a mismatched confirmation', () => {
    const errors = validateRegistration({
      organizationName: 'Nexora',
      name: 'Sana Malik',
      email: 'sana@nexora.pk',
      password: 'abcdefg1',
      confirmPassword: 'abcdefg2',
    })
    expect(errors.confirmPassword).toBe('The two passwords do not match.')
    expect(errors.password).toBeUndefined()
  })
})

describe('validateUserForm', () => {
  const valid = { name: 'Areeba Shah', email: 'areeba@nexora.pk', role: 'EMPLOYEE', department: '' }

  it('accepts a complete form with an empty department', () => {
    expect(hasErrors(validateUserForm(valid))).toBe(false)
  })

  it('requires a name, a valid e-mail address and a role', () => {
    const errors = validateUserForm({ name: ' ', email: 'areeba', role: '', department: '' })
    expect(errors.name).toBe('Enter the full name.')
    expect(errors.email).toMatch(/valid e-mail address/)
    expect(errors.role).toBe('Choose a role.')
  })

  it('rejects a role that does not exist', () => {
    expect(validateUserForm({ ...valid, role: 'INTERN' }).role).toBe('Choose a role.')
  })

  it('catches an e-mail address already in the organization, ignoring case', () => {
    const errors = validateUserForm({ ...valid, email: 'Areeba@Nexora.pk' }, ['areeba@nexora.pk'])
    expect(errors.email).toBe('A user with this e-mail address already exists.')
  })

  it('limits the department length', () => {
    expect(validateUserForm({ ...valid, department: 'x'.repeat(61) }).department).toBeDefined()
  })
})
