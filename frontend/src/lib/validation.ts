import { isRole } from '../types'

/*
  Form validation used by the auth and admin screens.
  Each validate* function returns an object with one message per invalid
  field; an empty object means the form is valid. The server checks the
  same rules again, this only gives quick feedback.
*/

export type FormErrors<Field extends string> = Partial<Record<Field, string>>

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const PASSWORD_MIN_LENGTH = 8

export function isEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim())
}

export function hasErrors(errors: object): boolean {
  return Object.values(errors).some(Boolean)
}

/** The password rules shown live under the password field (SC-02). */
export function passwordChecks(password: string) {
  return [
    {
      label: `${PASSWORD_MIN_LENGTH} or more characters`,
      ok: password.length >= PASSWORD_MIN_LENGTH,
    },
    { label: 'A letter', ok: /[A-Za-z]/.test(password) },
    { label: 'A digit', ok: /\d/.test(password) },
  ]
}

function emailError(email: string): string | undefined {
  if (!email.trim()) return 'Enter your e-mail address.'
  if (!isEmail(email)) return 'Enter a valid e-mail address, like name@company.com.'
  return undefined
}

export interface LoginForm {
  email: string
  password: string
}

export function validateLogin({ email, password }: LoginForm): FormErrors<keyof LoginForm> {
  return {
    email: emailError(email),
    password: !password
      ? 'Enter your password.'
      : password.length < PASSWORD_MIN_LENGTH
        ? `Passwords have at least ${PASSWORD_MIN_LENGTH} characters.`
        : undefined,
  }
}

export interface RegistrationForm {
  organizationName: string
  name: string
  email: string
  password: string
  confirmPassword: string
}

export function validateRegistration(form: RegistrationForm): FormErrors<keyof RegistrationForm> {
  const failedRule = passwordChecks(form.password).find((check) => !check.ok)
  return {
    organizationName: form.organizationName.trim() ? undefined : 'Enter the organization name.',
    name: form.name.trim() ? undefined : 'Enter your name.',
    email: emailError(form.email),
    password: !form.password
      ? 'Choose a password.'
      : failedRule
        ? `The password needs: ${failedRule.label.toLowerCase()}.`
        : undefined,
    confirmPassword:
      form.confirmPassword !== form.password ? 'The two passwords do not match.' : undefined,
  }
}

export interface UserForm {
  name: string
  email: string
  role: string
  department: string
}

/**
 * Validates the add-user form. `takenEmails` are the addresses already in
 * the organization, so a duplicate is caught before the request.
 */
export function validateUserForm(
  form: UserForm,
  takenEmails: string[] = [],
): FormErrors<keyof UserForm> {
  const email = form.email.trim().toLowerCase()
  return {
    name: form.name.trim().length >= 2 ? undefined : 'Enter the full name.',
    email:
      emailError(form.email) ??
      (takenEmails.some((taken) => taken.toLowerCase() === email)
        ? 'A user with this e-mail address already exists.'
        : undefined),
    role: isRole(form.role) ? undefined : 'Choose a role.',
    department:
      form.department.length > 60 ? 'Keep the department under 60 characters.' : undefined,
  }
}

export interface SettingsForm {
  organizationName: string
  /** Kept as text while typing; must be a whole number of days. */
  retentionDays: string
  consentText: string
}

export const MAX_RETENTION_DAYS = 3650

export function validateSettings(form: SettingsForm): FormErrors<keyof SettingsForm> {
  const days = form.retentionDays.trim()
  return {
    organizationName: form.organizationName.trim() ? undefined : 'Enter the organization name.',
    retentionDays: !/^\d+$/.test(days)
      ? 'Enter a whole number of days (0 or more).'
      : Number(days) > MAX_RETENTION_DAYS
        ? `Keep recordings for at most ${MAX_RETENTION_DAYS} days (10 years).`
        : undefined,
    consentText:
      form.consentText.trim().length >= 20
        ? undefined
        : 'Write a consent message of at least 20 characters.',
  }
}
