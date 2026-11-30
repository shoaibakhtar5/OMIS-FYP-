import { useCallback, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { search } from '../../api/dashboard'
import { ApiRequestError } from '../../api/errors'
import Badge from '../../components/Badge/Badge'
import Button from '../../components/Button/Button'
import Input from '../../components/Input/Input'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import Select from '../../components/Select/Select'
import { useAsync } from '../../hooks/useAsync'
import { formatMeetingDate } from '../../lib/meetings'
import { resultLink } from '../../lib/search'
import type { SearchResultType } from '../../types'
import styles from './search.module.css'

const TYPE_LABELS: Record<SearchResultType, string> = {
  MEETING: 'Meeting',
  TASK: 'Task',
  DECISION: 'Decision',
  RISK: 'Risk',
  TRANSCRIPT: 'Transcript',
}

const TYPES = Object.keys(TYPE_LABELS) as SearchResultType[]

/** The excerpt with each match of the words marked. */
function Highlighted({ text, query }: { text: string; query: string }) {
  const lower = text.toLowerCase()
  const needle = query.toLowerCase()
  const parts: { text: string; match: boolean }[] = []
  let from = 0
  for (let at = lower.indexOf(needle); at !== -1; at = lower.indexOf(needle, from)) {
    if (at > from) parts.push({ text: text.slice(from, at), match: false })
    parts.push({ text: text.slice(at, at + needle.length), match: true })
    from = at + needle.length
  }
  parts.push({ text: text.slice(from), match: false })
  return (
    <span dir="auto">
      {parts.map((part, i) => (part.match ? <mark key={i}>{part.text}</mark> : part.text))}
    </span>
  )
}

/** Keyword search over meetings and tasks the user may see (UC-21, Extended). */
export default function SearchPage() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q')?.trim() ?? ''
  const type = (params.get('type') ?? '') as SearchResultType | ''
  const [text, setText] = useState(q)
  const [error, setError] = useState('')

  const load = useCallback(
    () => (q.length >= 2 ? search({ q, ...(type ? { type } : {}) }) : Promise.resolve(null)),
    [q, type],
  )
  const results = useAsync(load)

  function submit(event: FormEvent) {
    event.preventDefault()
    const query = text.trim()
    if (query.length < 2) {
      setError('Enter at least two characters.')
      return
    }
    setError('')
    setParams(type ? { q: query, type } : { q: query })
  }

  let body
  if (!q) {
    body = (
      <p className={styles.muted}>
        Search the titles, agendas, decisions, risks, tasks and transcripts of the meetings you can
        open.
      </p>
    )
  } else if (results.error) {
    body = (
      <Notice tone="danger">
        {results.error instanceof ApiRequestError
          ? results.error.message
          : 'Search failed. Try again in a moment.'}
      </Notice>
    )
  } else if (results.loading || !results.data) {
    body = (
      <p className={styles.muted} role="status">
        Searching…
      </p>
    )
  } else if (results.data.length === 0) {
    body = (
      <div className={styles.empty}>
        <p className={styles.emptyTitle}>Nothing found for “{q}”.</p>
        <p className={styles.muted}>Try another word, or search all types.</p>
      </div>
    )
  } else {
    body = (
      <>
        <p className={styles.muted} role="status">
          {results.data.length} {results.data.length === 1 ? 'result' : 'results'} for “{q}”
        </p>
        <ul className={styles.results}>
          {results.data.map((result) => (
            <li key={`${result.type}-${result.id}`} className={styles.result}>
              <div className={styles.resultHead}>
                <Badge tone="neutral">{TYPE_LABELS[result.type]}</Badge>
                <Link to={resultLink(result)} className={styles.resultTitle}>
                  {result.meetingTitle}
                </Link>
                <span className={styles.muted}>{formatMeetingDate(result.meetingDate)}</span>
              </div>
              <p className={styles.excerpt}>
                <Highlighted text={result.excerpt} query={q} />
              </p>
            </li>
          ))}
        </ul>
      </>
    )
  }

  return (
    <div className={styles.page}>
      <PageHeader eyebrow="Extended" title="Search" />
      <form className={styles.form} role="search" onSubmit={submit} noValidate>
        <Input
          label="Search for"
          type="search"
          value={text}
          error={error}
          placeholder="e.g. pilot, OTP, campaign"
          onChange={(event) => setText(event.target.value)}
        />
        <Select
          label="Type"
          placeholder="All types"
          options={TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))}
          value={type}
          onChange={(event) => {
            const next = event.target.value
            setParams((current) => {
              const copy = new URLSearchParams(current)
              if (next) copy.set('type', next)
              else copy.delete('type')
              return copy
            })
          }}
        />
        <Button type="submit" className={styles.submit}>
          Search
        </Button>
      </form>
      {body}
    </div>
  )
}
