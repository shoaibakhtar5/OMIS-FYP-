import { describe, expect, it } from 'vitest'
import {
  hasErrors,
  isEmail,
  passwordChecks,
  validateLogin,
  validateMeetingForm,
  validateRegistration,
  validateSettings,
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

describe('validateSettings', () => {
  const valid = {
    organizationName: 'Nexora Technologies',
    retentionDays: '14',
    consentText: 'This meeting will be recorded and transcribed.',
  }

  it('accepts valid settings, including 0 days', () => {
    expect(hasErrors(validateSettings(valid))).toBe(false)
    expect(hasErrors(validateSettings({ ...valid, retentionDays: '0' }))).toBe(false)
  })

  it.each(['', '-1', '2.5', 'ten'])('rejects retention "%s"', (retentionDays) => {
    expect(validateSettings({ ...valid, retentionDays }).retentionDays).toBeDefined()
  })

  it('caps retention and requires a real consent text', () => {
    expect(validateSettings({ ...valid, retentionDays: '366' }).retentionDays).toMatch(/0 to 365/)
    expect(validateSettings({ ...valid, retentionDays: '365' }).retentionDays).toBeUndefined()
    expect(validateSettings({ ...valid, consentText: 'OK' }).consentText).toBeDefined()
  })
})

describe('validateMeetingForm (UC-07)', () => {
  const now = Date.parse('2026-11-29T07:00:00Z')
  const form = {
    title: 'Release checklist',
    date: '2026-12-02',
    time: '14:00',
    expectedMinutes: '45',
    agenda: '',
    participantIds: ['u-pm', 'u-emp'],
  }
  const future = '2026-12-02T09:00:00Z'

  it('accepts a complete form in the future', () => {
    expect(hasErrors(validateMeetingForm(form, future, { organizerId: 'u-pm', now }))).toBe(false)
  })

  it('requires a title, a date and a start time', () => {
    const errors = validateMeetingForm({ ...form, title: ' ', date: '', time: '' }, null, {
      organizerId: 'u-pm',
      now,
    })
    expect(errors).toMatchObject({
      title: 'Enter a title.',
      date: 'Choose a date.',
      time: 'Choose a start time.',
    })
  })

  it('rejects a date and time in the past (UC-07 2.a)', () => {
    const errors = validateMeetingForm(form, '2026-11-29T06:59:00Z', { organizerId: 'u-pm', now })
    expect(errors.time).toMatch(/already passed/)
  })

  it('allows a past start when editing a meeting that has started', () => {
    const errors = validateMeetingForm(form, '2026-11-24T05:00:00Z', {
      organizerId: 'u-pm',
      now,
      checkPast: false,
    })
    expect(errors.time).toBeUndefined()
  })

  it('needs at least one participant besides the organizer (UC-07 2.b)', () => {
    const errors = validateMeetingForm({ ...form, participantIds: ['u-pm'] }, future, {
      organizerId: 'u-pm',
      now,
    })
    expect(errors.participantIds).toBe('Add at least one participant besides yourself.')
  })

  it('limits the title and the length', () => {
    const errors = validateMeetingForm(
      { ...form, title: 'x'.repeat(201), expectedMinutes: '600' },
      future,
      { organizerId: 'u-pm', now },
    )
    expect(errors.title).toMatch(/200/)
    expect(errors.expectedMinutes).toBeDefined()
  })
})
