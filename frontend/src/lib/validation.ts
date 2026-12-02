import { isRole, RETENTION_MAX_DAYS } from '../types'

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

/**
 * After a failed submit, moves the keyboard focus to the first field marked
 * invalid, so keyboard and screen reader users land on the error message.
 * Waits one tick so React has drawn the errors first.
 */
export function focusFirstInvalid(form: HTMLFormElement) {
  setTimeout(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0)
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

/** The message for a new password that breaks a rule, as used by registration and the profile. */
function newPasswordError(password: string): string | undefined {
  if (!password) return 'Choose a password.'
  const failedRule = passwordChecks(password).find((check) => !check.ok)
  return failedRule ? `The password needs: ${failedRule.label.toLowerCase()}.` : undefined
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

export interface AccessRequestForm {
  organizationName: string
  contactName: string
  contactEmail: string
  message: string
}

export const ACCESS_MESSAGE_MAX = 500

/** EP-01: an organization asks to join OMIS (the Super Admin approves it). */
export function validateAccessRequest(
  form: AccessRequestForm,
): FormErrors<keyof AccessRequestForm> {
  return {
    organizationName: form.organizationName.trim() ? undefined : 'Enter the organization name.',
    contactName: form.contactName.trim() ? undefined : 'Enter your name.',
    contactEmail: emailError(form.contactEmail),
    message:
      form.message.length > ACCESS_MESSAGE_MAX
        ? `Keep the message under ${ACCESS_MESSAGE_MAX} characters.`
        : undefined,
  }
}

export const NAME_MAX = 120
export const DEPARTMENT_MAX = 60

export interface ProfileForm {
  name: string
  department: string
}

/** EP-11: the signed-in user's own name and department (FR-UM-14). */
export function validateProfile(form: ProfileForm): FormErrors<keyof ProfileForm> {
  const name = form.name.trim()
  return {
    name: !name
      ? 'Enter your name.'
      : name.length > NAME_MAX
        ? `Keep the name under ${NAME_MAX} characters.`
        : undefined,
    department:
      form.department.trim().length > DEPARTMENT_MAX
        ? `Keep the department under ${DEPARTMENT_MAX} characters.`
        : undefined,
  }
}

export interface PasswordChangeForm {
  currentPassword: string
  newPassword: string
  confirmPassword: string
}

/**
 * EP-11: changing your own password needs the current password, a new one
 * that follows the registration rules, and the same new password again.
 */
export function validatePasswordChange(
  form: PasswordChangeForm,
): FormErrors<keyof PasswordChangeForm> {
  return {
    currentPassword: form.currentPassword ? undefined : 'Enter your current password.',
    newPassword:
      newPasswordError(form.newPassword) ??
      (form.newPassword === form.currentPassword
        ? 'Choose a password different from the current one.'
        : undefined),
    confirmPassword:
      form.confirmPassword !== form.newPassword ? 'The two passwords do not match.' : undefined,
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
      form.department.length > DEPARTMENT_MAX
        ? `Keep the department under ${DEPARTMENT_MAX} characters.`
        : undefined,
  }
}

export interface SettingsForm {
  organizationName: string
  /** Kept as text while typing; must be a whole number of days. */
  retentionDays: string
  consentText: string
}

export function validateSettings(form: SettingsForm): FormErrors<keyof SettingsForm> {
  const days = form.retentionDays.trim()
  return {
    organizationName: form.organizationName.trim() ? undefined : 'Enter the organization name.',
    retentionDays: !/^\d+$/.test(days)
      ? 'Enter a whole number of days (0 or more).'
      : Number(days) > RETENTION_MAX_DAYS
        ? `Enter a number of days from 0 to ${RETENTION_MAX_DAYS}.`
        : undefined,
    consentText:
      form.consentText.trim().length >= 20
        ? undefined
        : 'Write a consent message of at least 20 characters.',
  }
}

export interface MeetingForm {
  title: string
  /** "YYYY-MM-DD" in Pakistan time. */
  date: string
  /** "HH:mm" in Pakistan time. */
  time: string
  expectedMinutes: string
  agenda: string
  participantIds: string[]
}

export const MEETING_TITLE_MAX = 200
export const AGENDA_MAX = 2000

/**
 * UC-07 alternative courses: title and date are required, the date may not
 * be in the past, and at least one participant besides the organizer is
 * needed. `startIso` is the chosen start in UTC (null when date or time is
 * missing); `checkPast` is off when editing a meeting that has started.
 */
export function validateMeetingForm(
  form: MeetingForm,
  startIso: string | null,
  options: { organizerId: string; now?: number; checkPast?: boolean },
): FormErrors<keyof MeetingForm> {
  const { organizerId, now = Date.now(), checkPast = true } = options
  const title = form.title.trim()
  const minutes = Number(form.expectedMinutes)
  return {
    title: !title
      ? 'Enter a title.'
      : title.length > MEETING_TITLE_MAX
        ? `Keep the title under ${MEETING_TITLE_MAX} characters.`
        : undefined,
    date: !form.date ? 'Choose a date.' : undefined,
    time: !form.time
      ? 'Choose a start time.'
      : checkPast && startIso && new Date(startIso).getTime() <= now
        ? 'This time has already passed. Choose a time in the future.'
        : undefined,
    expectedMinutes:
      Number.isInteger(minutes) && minutes >= 5 && minutes <= 180
        ? undefined
        : 'Choose a length from 5 minutes to 3 hours.',
    agenda:
      form.agenda.length > AGENDA_MAX
        ? `Keep the agenda under ${AGENDA_MAX} characters.`
        : undefined,
    participantIds: form.participantIds.some((id) => id !== organizerId)
      ? undefined
      : 'Add at least one participant besides yourself.',
  }
}

export interface UploadDetailsForm {
  title: string
  /** "YYYY-MM-DD" in Pakistan time. */
  date: string
  /** "HH:mm" in Pakistan time. */
  time: string
  agenda: string
}

/**
 * EP-17 (UC-10): the meeting an uploaded recording comes from. It was held
 * outside OMIS, so its date and time must not be in the future. `heldIso`
 * is the chosen moment in UTC (null when date or time is missing).
 */
export function validateUploadDetails(
  form: UploadDetailsForm,
  heldIso: string | null,
  now = Date.now(),
): FormErrors<keyof UploadDetailsForm> {
  const title = form.title.trim()
  return {
    title: !title
      ? 'Enter a title.'
      : title.length > MEETING_TITLE_MAX
        ? `Keep the title under ${MEETING_TITLE_MAX} characters.`
        : undefined,
    date: !form.date ? 'Choose the date of the meeting.' : undefined,
    time: !form.time
      ? 'Choose when it started.'
      : heldIso && new Date(heldIso).getTime() > now
        ? 'This time is in the future. Upload a meeting that has already taken place.'
        : undefined,
    agenda:
      form.agenda.length > AGENDA_MAX
        ? `Keep the agenda under ${AGENDA_MAX} characters.`
        : undefined,
  }
}
