import { useState, type FormEvent } from 'react'
import { getSettings, saveSettings } from '../../api/admin'
import { ApiRequestError } from '../../api/errors'
import Button from '../../components/Button/Button'
import ConfirmDialog from '../../components/ConfirmDialog/ConfirmDialog'
import Input from '../../components/Input/Input'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import SegmentedControl from '../../components/SegmentedControl/SegmentedControl'
import Textarea from '../../components/Textarea/Textarea'
import { useToast } from '../../components/Toast/useToast'
import { useAsync } from '../../hooks/useAsync'
import {
  focusFirstInvalid,
  hasErrors,
  validateSettings,
  type FormErrors,
  type SettingsForm,
} from '../../lib/validation'
import type { OrgSettings, TranscriptLanguage } from '../../types'
import styles from './admin.module.css'
import AuditLogCard from './AuditLogCard'

const LANGUAGES = [
  { value: 'en' as const, label: 'English' },
  { value: 'ur' as const, label: 'اردو', lang: 'ur' },
  { value: 'mixed' as const, label: 'Mixed' },
]

/** Warning shown while the new retention would delete stored recordings. */
function retentionWarning(saved: number, typed: string): string | null {
  if (!/^\d+$/.test(typed)) return null
  const days = Number(typed)
  if (days >= saved) return null
  if (days === 0) return 'Recordings will be deleted as soon as they are processed.'
  return `Shortening this deletes stored recordings older than ${days} days at the next clean-up.`
}

interface SettingsFormCardProps {
  saved: OrgSettings
  onSaved: (settings: OrgSettings) => void
  /** Throw away the edits (the parent re-creates this form). */
  onCancel: () => void
}

/** The settings form. It starts from the saved settings each time it is created. */
function SettingsFormCard({ saved, onSaved, onCancel }: SettingsFormCardProps) {
  const { showToast } = useToast()
  const [form, setForm] = useState<SettingsForm>({
    organizationName: saved.organizationName,
    retentionDays: String(saved.retentionDays),
    consentText: saved.consentText,
  })
  const [language, setLanguage] = useState<TranscriptLanguage>(saved.defaultLanguage)
  const [errors, setErrors] = useState<FormErrors<keyof SettingsForm>>({})
  const [saving, setSaving] = useState(false)

  function update(field: keyof SettingsForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }))
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }))
  }

  const [confirming, setConfirming] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const found = validateSettings(form)
    setErrors(found)
    if (hasErrors(found)) {
      focusFirstInvalid(event.currentTarget as HTMLFormElement)
      return
    }
    // UC-06 2.c: shortening retention deletes stored recordings, so ask first.
    if (Number(form.retentionDays) < saved.retentionDays) {
      setConfirming(true)
      return
    }
    await save()
  }

  async function save() {
    setConfirming(false)
    setSaving(true)
    try {
      const result = await saveSettings({
        organizationName: form.organizationName.trim(),
        retentionDays: Number(form.retentionDays),
        consentText: form.consentText.trim(),
        defaultLanguage: language,
        timeZone: saved.timeZone,
      })
      showToast('Settings saved.', 'success')
      onSaved(result)
    } catch (err) {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Could not save the settings.',
        'danger',
      )
      setSaving(false)
    }
  }

  const warning = retentionWarning(saved.retentionDays, form.retentionDays)

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate>
      <Input
        label="Organization name"
        value={form.organizationName}
        error={errors.organizationName}
        onChange={(event) => update('organizationName', event.target.value)}
      />
      <div>
        <div className={styles.retentionRow}>
          <Input
            label="Keep recordings for"
            inputMode="numeric"
            value={form.retentionDays}
            error={errors.retentionDays}
            onChange={(event) => update('retentionDays', event.target.value)}
          />
          <span className={styles.retentionUnit}>days after processing</span>
        </div>
        <p className={styles.fieldHint}>
          Transcripts, summaries and tasks are kept. 0 deletes the recording as soon as it is
          processed.
        </p>
      </div>
      {warning && <Notice tone="warning">{warning}</Notice>}
      <SegmentedControl
        label="Default meeting language"
        options={LANGUAGES}
        value={language}
        onChange={setLanguage}
      />
      <Textarea
        label="Consent text"
        hint="Shown before a recording starts and before an upload."
        value={form.consentText}
        error={errors.consentText}
        onChange={(event) => update('consentText', event.target.value)}
      />
      <p className={styles.fieldHint}>
        Times are shown in the {saved.timeZone.replace('_', ' ')} time zone.
      </p>
      <div className={styles.buttons}>
        <Button type="submit" loading={saving}>
          Save settings
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        title="Shorten the retention period?"
        confirmLabel="Save and shorten"
        danger
        onCancel={() => setConfirming(false)}
        onConfirm={() => void save()}
      >
        Recordings older than {form.retentionDays} days will be deleted at the next clean-up. Their
        transcripts, summaries and tasks are kept.
      </ConfirmDialog>
    </form>
  )
}

/** SC-12 Organization settings, with the latest audit log entries. */
export default function OrgSettingsPage() {
  const { data: saved, error, setData } = useAsync(getSettings)
  // Changing the key re-creates the form, which resets it to the saved values.
  const [formKey, setFormKey] = useState(0)

  return (
    <div className={styles.page}>
      <PageHeader eyebrow="Super Admin" title="Organization settings" />

      <div className={styles.settingsGrid}>
        <section className={styles.card} aria-label="Settings">
          {error ? (
            <Notice tone="danger">Could not load the settings.</Notice>
          ) : !saved ? (
            <p className={styles.muted} role="status">
              Loading settings…
            </p>
          ) : (
            <SettingsFormCard
              key={formKey}
              saved={saved}
              onSaved={(result) => {
                setData(() => result)
                setFormKey((k) => k + 1)
              }}
              onCancel={() => setFormKey((k) => k + 1)}
            />
          )}
        </section>

        <AuditLogCard limit={8} />
      </div>
    </div>
  )
}
