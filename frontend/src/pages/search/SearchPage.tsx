import { useCallback, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { search } from '../../api/dashboard'
import { ApiRequestError } from '../../api/errors'
import { userDirectory } from '../../api/users'
import Badge from '../../components/Badge/Badge'
import Button from '../../components/Button/Button'
import Input from '../../components/Input/Input'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import Select from '../../components/Select/Select'
import { useAsync } from '../../hooks/useAsync'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { formatMeetingDate } from '../../lib/meetings'
import { resultLink, searchDates } from '../../lib/search'
import { MANAGER_ROLES, type DirectoryEntry, type SearchResultType } from '../../types'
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
  const { user } = useCurrentUser()
  const [params, setParams] = useSearchParams()
  const q = params.get('q')?.trim() ?? ''
  const type = (params.get('type') ?? '') as SearchResultType | ''
  /** "YYYY-MM-DD" dates in Pakistan time, or "". */
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  // Only these roles may read the list of people (EP-10), so an Employee has no participant filter.
  const canPickPeople = user !== null && MANAGER_ROLES.includes(user.role)
  const participant = canPickPeople ? (params.get('participant') ?? '') : ''
  const datesWrong = !!from && !!to && from > to
  const [text, setText] = useState(q)
  const [error, setError] = useState('')

  const load = useCallback(
    () =>
      q.length >= 2 && !datesWrong
        ? search({
            q,
            ...(type ? { type } : {}),
            ...(participant ? { participantId: participant } : {}),
            ...searchDates(from, to),
          })
        : Promise.resolve(null),
    [q, type, participant, from, to, datesWrong],
  )
  const results = useAsync(load)

  const loadPeople = useCallback(
    (): Promise<DirectoryEntry[]> => (canPickPeople ? userDirectory() : Promise.resolve([])),
    [canPickPeople],
  )
  const people = useAsync(loadPeople)

  function submit(event: FormEvent) {
    event.preventDefault()
    const query = text.trim()
    if (query.length < 2) {
      setError('Enter at least two characters.')
      return
    }
    setError('')
    setFilter('q', query)
  }

  /** Changes one search parameter in the address, keeping the others. */
  function setFilter(name: 'q' | 'type' | 'participant' | 'from' | 'to', value: string) {
    setParams((current) => {
      const copy = new URLSearchParams(current)
      if (value) copy.set(name, value)
      else copy.delete(name)
      return copy
    })
  }

  let body
  if (!q) {
    body = (
      <p className={styles.muted}>
        Search the titles, agendas, decisions, risks, tasks and transcripts of the meetings you can
        open.
      </p>
    )
  } else if (datesWrong) {
    body = <Notice tone="warning">The From date is after the To date. Change one of them.</Notice>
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
        <p className={styles.muted}>Try another word or fewer filters.</p>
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
                  <bdi>{result.meetingTitle}</bdi>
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
        <div className={styles.query}>
          <Input
            label="Search for"
            type="search"
            value={text}
            error={error}
            placeholder="e.g. pilot, OTP, campaign"
            onChange={(event) => setText(event.target.value)}
          />
          <Button type="submit" className={styles.submit}>
            Search
          </Button>
        </div>
        <div className={styles.filters}>
          <Select
            label="Type"
            placeholder="All types"
            options={TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))}
            value={type}
            onChange={(event) => setFilter('type', event.target.value)}
          />
          {canPickPeople && (
            <Select
              label="Participant"
              placeholder="Anyone"
              options={(people.data ?? []).map((p) => ({ value: p.id, label: p.name }))}
              value={participant}
              error={people.error ? 'The list of people could not be loaded.' : undefined}
              onChange={(event) => setFilter('participant', event.target.value)}
            />
          )}
          <Input
            label="From"
            type="date"
            value={from}
            onChange={(event) => setFilter('from', event.target.value)}
          />
          <Input
            label="To"
            type="date"
            value={to}
            onChange={(event) => setFilter('to', event.target.value)}
          />
        </div>
      </form>
      {body}
    </div>
  )
}
