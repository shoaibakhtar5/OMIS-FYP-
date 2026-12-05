import { Link } from 'react-router'
import { dayKey, formatTime, shiftMonth } from '../../lib/meetings'
import type { Meeting } from '../../types'
import { meetingLink } from './meetingLinks'
import styles from './meetings.module.css'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const monthTitle = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

interface MeetingCalendarProps {
  meetings: Meeting[]
  /** "YYYY-MM" */
  month: string
  onMonthChange: (month: string) => void
}

/** Month grid (Monday first) with each meeting on its day. */
export default function MeetingCalendar({ meetings, month, onMonthChange }: MeetingCalendarProps) {
  const [year, m] = month.split('-').map(Number)
  const firstWeekday = (new Date(Date.UTC(year, m - 1, 1)).getUTCDay() + 6) % 7
  const daysInMonth = new Date(Date.UTC(year, m, 0)).getUTCDate()
  const today = dayKey(new Date())

  const byDay = new Map<string, Meeting[]>()
  for (const meeting of [...meetings].sort((a, b) =>
    a.scheduledStart.localeCompare(b.scheduledStart),
  )) {
    const key = dayKey(meeting.scheduledStart)
    byDay.set(key, [...(byDay.get(key) ?? []), meeting])
  }

  const cells: (number | null)[] = [
    ...Array<null>(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)

  return (
    <div className={styles.calendar}>
      <div className={styles.calendarHeader}>
        <button
          type="button"
          className={styles.monthButton}
          onClick={() => onMonthChange(shiftMonth(month, -1))}
          aria-label="Previous month"
        >
          ‹
        </button>
        <h2 className={styles.monthTitle} aria-live="polite">
          {monthTitle.format(new Date(Date.UTC(year, m - 1, 1)))}
        </h2>
        <button
          type="button"
          className={styles.monthButton}
          onClick={() => onMonthChange(shiftMonth(month, 1))}
          aria-label="Next month"
        >
          ›
        </button>
      </div>

      <div className={styles.grid} role="grid" aria-label="Meetings by day">
        <div role="row" className={styles.weekRow}>
          {WEEKDAYS.map((day) => (
            <div key={day} role="columnheader" className={styles.weekday}>
              {day}
            </div>
          ))}
        </div>
        {Array.from({ length: cells.length / 7 }, (_, week) => (
          <div key={week} role="row" className={styles.weekRow}>
            {cells.slice(week * 7, week * 7 + 7).map((day, index) => {
              if (day === null) {
                return <div key={index} role="gridcell" className={styles.emptyDay} />
              }
              const key = `${month}-${String(day).padStart(2, '0')}`
              const items = byDay.get(key) ?? []
              return (
                <div
                  key={index}
                  role="gridcell"
                  className={`${styles.day} ${key === today ? styles.today : ''}`}
                  aria-label={`${day} ${items.length ? `, ${items.length} meetings` : ''}`}
                >
                  <span className={styles.dayNumber}>{day}</span>
                  {items.map((meeting) => (
                    <Link
                      key={meeting.id}
                      to={meetingLink(meeting)}
                      className={`${styles.event} ${styles[`event_${meeting.status}`]}`}
                    >
                      <span className={styles.eventTime}>{formatTime(meeting.scheduledStart)}</span>{' '}
                      <bdi>{meeting.title}</bdi>
                    </Link>
                  ))}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
