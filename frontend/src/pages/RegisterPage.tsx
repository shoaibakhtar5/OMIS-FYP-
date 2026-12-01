import { useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { ApiRequestError } from '../api/errors'
import Button from '../components/Button/Button'
import Input from '../components/Input/Input'
import Logo from '../components/Logo/Logo'
import Notice from '../components/Notice/Notice'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { homePathForRole } from '../layouts/navigation'
import {
  focusFirstInvalid,
  hasErrors,
  passwordChecks,
  validateRegistration,
  type FormErrors,
  type RegistrationForm,
} from '../lib/validation'
import styles from './auth.module.css'

const EMPTY_FORM: RegistrationForm = {
  organizationName: '',
  name: '',
  email: '',
  password: '',
  confirmPassword: '',
}

/** SC-02 Organization registration: the first user becomes the Super Admin. */
export default function RegisterPage() {
  const { user, checking, register } = useCurrentUser()
  const navigate = useNavigate()
  const [form, setForm] = useState(EMPTY_FORM)
  const [errors, setErrors] = useState<FormErrors<keyof RegistrationForm>>({})
  const [submitError, setSubmitError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const typed = useRef(new Set<keyof RegistrationForm>())

  if (!checking && user && !submitting) {
    return <Navigate to={homePathForRole(user.role)} replace />
  }

  function update(field: keyof RegistrationForm, value: string) {
    typed.current.add(field)
    setForm((current) => ({ ...current, [field]: value }))
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  /**
   * SC-02 inline validation: a field is checked when the user leaves it,
   * once they have typed in it. Untouched fields are checked on Register.
   */
  function checkField(field: keyof RegistrationForm) {
    if (!typed.current.has(field)) return
    setErrors((current) => ({ ...current, [field]: validateRegistration(form)[field] }))
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitError('')
    const found = validateRegistration(form)
    setErrors(found)
    if (hasErrors(found)) {
      focusFirstInvalid(event.currentTarget as HTMLFormElement)
      return
    }

    setSubmitting(true)
    try {
      const created = await register({
        organizationName: form.organizationName.trim(),
        name: form.name.trim(),
        email: form.email.trim(),
        password: form.password,
      })
      // UC-01: the new Super Admin continues to user management to add users.
      navigate(created.role === 'SUPER_ADMIN' ? '/admin/users' : homePathForRole(created.role), {
        replace: true,
      })
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 409) {
        setErrors({ email: 'This e-mail address is already registered. Log in instead.' })
      } else {
        setSubmitError('We could not register the organization. Try again in a moment.')
      }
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
          <p className={styles.eyebrow}>Step 1 of 1</p>
          <h1>Register your organization</h1>
          <p className={styles.lead}>
            You will become the Super Admin and can add users afterwards.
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
                value={form.name}
                error={errors.name}
                onChange={(event) => update('name', event.target.value)}
                onBlur={() => checkField('name')}
                autoComplete="name"
              />
              <Input
                label="E-mail address"
                type="email"
                value={form.email}
                error={errors.email}
                onChange={(event) => update('email', event.target.value)}
                onBlur={() => checkField('email')}
                autoComplete="email"
              />
            </div>
            <div className={styles.twoColumns}>
              <Input
                label="Password"
                type="password"
                value={form.password}
                error={errors.password}
                onChange={(event) => update('password', event.target.value)}
                onBlur={() => checkField('password')}
                autoComplete="new-password"
              />
              <Input
                label="Confirm password"
                type="password"
                placeholder="Repeat the password"
                value={form.confirmPassword}
                error={errors.confirmPassword}
                onChange={(event) => update('confirmPassword', event.target.value)}
                onBlur={() => checkField('confirmPassword')}
                autoComplete="new-password"
              />
            </div>

            <ul className={styles.rules} aria-label="Password rules">
              {passwordChecks(form.password).map((check) => (
                <li key={check.label} className={`${styles.rule} ${check.ok ? styles.ruleOk : ''}`}>
                  <span className={styles.ruleMark} aria-hidden="true">
                    {check.ok ? '✓' : ''}
                  </span>
                  {check.label}
                  <span className="visually-hidden">{check.ok ? ' (done)' : ' (missing)'}</span>
                </li>
              ))}
            </ul>

            <Button type="submit" className={styles.submit} loading={submitting}>
              Register organization
            </Button>
          </form>
        </div>
        <p className={styles.centeredFooter}>
          Already registered? <Link to="/login">Log in</Link>
        </p>
      </div>
    </main>
  )
}
