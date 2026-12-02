import { useRef, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router'
import { requestOrganizationAccess } from '../api/auth'
import { ApiRequestError } from '../api/errors'
import Button from '../components/Button/Button'
import Input from '../components/Input/Input'
import Logo from '../components/Logo/Logo'
import Notice from '../components/Notice/Notice'
import Textarea from '../components/Textarea/Textarea'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { homePathForRole } from '../layouts/navigation'
import {
  focusFirstInvalid,
  hasErrors,
  validateAccessRequest,
  type AccessRequestForm,
  type FormErrors,
} from '../lib/validation'
import styles from './auth.module.css'

const EMPTY_FORM: AccessRequestForm = {
  organizationName: '',
  contactName: '',
  contactEmail: '',
  message: '',
}

/**
 * SC-02, platform model (docs/ISSUES.md): an organization asks to join OMIS.
 * Nothing is created yet. The OMIS platform's Super Admin approves the
 * request, which creates the organization and a CEO account for the contact
 * person; the CEO then adds the organization's other users.
 */
export default function RequestAccessPage() {
  const { user, checking } = useCurrentUser()
  const [form, setForm] = useState(EMPTY_FORM)
  const [errors, setErrors] = useState<FormErrors<keyof AccessRequestForm>>({})
  const [submitError, setSubmitError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [sent, setSent] = useState(false)
  const typed = useRef(new Set<keyof AccessRequestForm>())

  if (!checking && user) return <Navigate to={homePathForRole(user.role)} replace />

  function update(field: keyof AccessRequestForm, value: string) {
    typed.current.add(field)
    setForm((current) => ({ ...current, [field]: value }))
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  /** Inline validation: a field is checked when left, once typed in (SC-02). */
  function checkField(field: keyof AccessRequestForm) {
    if (!typed.current.has(field)) return
    setErrors((current) => ({ ...current, [field]: validateAccessRequest(form)[field] }))
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitError('')
    const found = validateAccessRequest(form)
    setErrors(found)
    if (hasErrors(found)) {
      focusFirstInvalid(event.currentTarget as HTMLFormElement)
      return
    }
    setSubmitting(true)
    try {
      await requestOrganizationAccess({
        organizationName: form.organizationName.trim(),
        contactName: form.contactName.trim(),
        contactEmail: form.contactEmail.trim(),
        message: form.message.trim() || undefined,
      })
      setSent(true)
    } catch (error) {
      if (error instanceof ApiRequestError && error.code === 'EMAIL_TAKEN') {
        setErrors({ contactEmail: 'An account with this e-mail address exists. Log in instead.' })
      } else if (error instanceof ApiRequestError && error.code === 'REQUEST_PENDING') {
        setErrors({
          contactEmail: 'A request from this e-mail address is already waiting for approval.',
        })
      } else {
        setSubmitError('We could not send the request. Try again in a moment.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className={styles.centered}>
      <div className={styles.registerBox}>
        <div className={styles.brandRow}>
          <Logo />
          OMIS
        </div>
        <div className={styles.registerCard}>
          {sent ? (
            <div role="status">
              <h1>Request sent</h1>
              <p className={styles.lead}>
                The OMIS team will review the request for {form.organizationName.trim()}. Once it is
                approved, {form.contactEmail.trim()} receives a one-time link to set the password of
                the organization&apos;s CEO account. The CEO then adds everyone else.
              </p>
              <Link to="/login">Back to the login page</Link>
            </div>
          ) : (
            <>
              <h1>Request access for your organization</h1>
              <p className={styles.lead}>
                OMIS is run by its platform team, who approve each organization. You will get the
                organization&apos;s first account, as its CEO.
              </p>

              <form className={styles.form} onSubmit={handleSubmit} noValidate>
                {submitError && <Notice tone="danger">{submitError}</Notice>}
                <Input
                  label="Organization name"
                  value={form.organizationName}
                  error={errors.organizationName}
                  onChange={(event) => update('organizationName', event.target.value)}
                  onBlur={() => checkField('organizationName')}
                  autoComplete="organization"
                  autoFocus
                />
                <div className={styles.twoColumns}>
                  <Input
                    label="Your name"
                    value={form.contactName}
                    error={errors.contactName}
                    onChange={(event) => update('contactName', event.target.value)}
                    onBlur={() => checkField('contactName')}
                    autoComplete="name"
                  />
                  <Input
                    label="Work e-mail address"
                    type="email"
                    value={form.contactEmail}
                    error={errors.contactEmail}
                    onChange={(event) => update('contactEmail', event.target.value)}
                    onBlur={() => checkField('contactEmail')}
                    autoComplete="email"
                  />
                </div>
                <Textarea
                  label="Message to the OMIS team (optional)"
                  hint="For example the size of your organization and the languages of your meetings."
                  value={form.message}
                  error={errors.message}
                  onChange={(event) => update('message', event.target.value)}
                  onBlur={() => checkField('message')}
                  rows={3}
                />
                <Button type="submit" className={styles.submit} loading={submitting}>
                  Send request
                </Button>
              </form>
            </>
          )}
        </div>
        <p className={styles.centeredFooter}>
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </div>
    </main>
  )
}
