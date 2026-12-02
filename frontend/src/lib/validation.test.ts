import { describe, expect, it } from 'vitest'
import {
  hasErrors,
  isEmail,
  passwordChecks,
  validateLogin,
  validateMeetingForm,
  validatePasswordChange,
  validateProfile,
  validateAccessRequest,
  validateSettings,
  validateUploadDetails,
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
})

describe('validateAccessRequest (EP-01)', () => {
  const valid = {
    organizationName: 'Margalla Foods',
    contactName: 'Imran Qureshi',
    contactEmail: 'imran@margalla.pk',
    message: '',
  }

  it('accepts a request with an empty message', () => {
    expect(hasErrors(validateAccessRequest(valid))).toBe(false)
  })

  it('needs the organization, a name and a valid e-mail address', () => {
    const errors = validateAccessRequest({
      ...valid,
      organizationName: ' ',
      contactName: '',
      contactEmail: 'imran@',
    })
    expect(errors.organizationName).toBe('Enter the organization name.')
    expect(errors.contactName).toBe('Enter your name.')
    expect(errors.contactEmail).toMatch(/valid e-mail address/)
  })

  it('limits the message length', () => {
    expect(validateAccessRequest({ ...valid, message: 'x'.repeat(501) }).message).toMatch(/500/)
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

describe('validateProfile (EP-11)', () => {
  it('accepts a name with an empty department', () => {
    expect(hasErrors(validateProfile({ name: 'Hamza Raza', department: '' }))).toBe(false)
  })

  it('requires a name and limits both lengths', () => {
    expect(validateProfile({ name: '  ', department: '' }).name).toBe('Enter your name.')
    const tooLong = validateProfile({ name: 'a'.repeat(121), department: 'b'.repeat(61) })
    expect(tooLong.name).toBe('Keep the name under 120 characters.')
    expect(tooLong.department).toBe('Keep the department under 60 characters.')
  })
})

describe('validatePasswordChange (EP-11)', () => {
  const valid = {
    currentPassword: 'oldpass123',
    newPassword: 'newpass123',
    confirmPassword: 'newpass123',
  }

  it('accepts a valid change', () => {
    expect(hasErrors(validatePasswordChange(valid))).toBe(false)
  })

  it('needs the current password', () => {
    expect(validatePasswordChange({ ...valid, currentPassword: '' }).currentPassword).toBe(
      'Enter your current password.',
    )
  })

  it('follows the registration rules for the new password', () => {
    const check = (newPassword: string) =>
      validatePasswordChange({ ...valid, newPassword, confirmPassword: newPassword }).newPassword
    expect(check('')).toBe('Choose a password.')
    expect(check('abc1')).toBe('The password needs: 8 or more characters.')
    expect(check('12345678')).toBe('The password needs: a letter.')
    expect(check('abcdefgh')).toBe('The password needs: a digit.')
  })

  it('refuses the current password as the new one', () => {
    expect(
      validatePasswordChange({
        currentPassword: 'oldpass123',
        newPassword: 'oldpass123',
        confirmPassword: 'oldpass123',
      }).newPassword,
    ).toBe('Choose a password different from the current one.')
  })

  it('needs the repeat to match', () => {
    expect(
      validatePasswordChange({ ...valid, confirmPassword: 'newpass124' }).confirmPassword,
    ).toBe('The two passwords do not match.')
  })
})

describe('validateUploadDetails (EP-17, UC-10)', () => {
  const now = Date.parse('2026-12-02T10:00:00Z')
  const valid = { title: 'Vendor call', date: '2026-12-01', time: '15:00', agenda: '' }

  it('accepts a meeting that has already taken place', () => {
    expect(hasErrors(validateUploadDetails(valid, '2026-12-01T10:00:00Z', now))).toBe(false)
  })

  it('needs a title, a date and a start time', () => {
    const errors = validateUploadDetails({ ...valid, title: ' ', date: '', time: '' }, null, now)
    expect(errors.title).toBe('Enter a title.')
    expect(errors.date).toBe('Choose the date of the meeting.')
    expect(errors.time).toBe('Choose when it started.')
  })

  it('refuses a meeting in the future', () => {
    expect(validateUploadDetails(valid, '2026-12-03T10:00:00Z', now).time).toMatch(/in the future/)
  })
})
