import { useCallback, useState } from 'react'
import { Link } from 'react-router'
import { getDashboard } from '../../api/dashboard'
import { ApiRequestError } from '../../api/errors'
import { listAllMeetings } from '../../api/meetings'
import Notice from '../../components/Notice/Notice'
import PageHeader from '../../components/PageHeader/PageHeader'
import SegmentedControl from '../../components/SegmentedControl/SegmentedControl'
import { useAsync } from '../../hooks/useAsync'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { greeting, meetingsPerWeek, meetingsPerWeekRange } from '../../lib/dashboard'
import { MANAGER_ROLES, ROLE_LABELS, type DashboardQuery } from '../../types'
import styles from './dashboard.module.css'
import { AdminView, CeoView, EmployeeView, HrView, MarketingView, PmView } from './RoleDashboards'

type Days = '7' | '30' | '90'

const dateLine = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'Asia/Karachi',
})

/** SC-03 Dashboard: what the user's role needs to see (SRS Table 17). */
export default function DashboardPage() {
  const { user } = useCurrentUser()
  const [days, setDays] = useState<Days>('30')
  const isAdmin = user?.role === 'SUPER_ADMIN'

  const load = useCallback(async () => {
    const query: DashboardQuery = { days: Number(days) as DashboardQuery['days'] }
    // Meetings per week is counted from the meetings the user may see.
    // The Super Admin has no access to meetings (BR-07).
    const [dashboard, meetings] = await Promise.all([
      getDashboard(query),
      // Only the weeks the chart shows, read within the server's page limit.
      isAdmin ? Promise.resolve([]) : listAllMeetings(meetingsPerWeekRange()),
    ])
    return { dashboard, weeks: meetingsPerWeek(meetings) }
  }, [days, isAdmin])
  const data = useAsync(load)

  if (!user) return null
  const firstName = user.name.split(' ')[0]
  const title =
    user.role === 'CEO'
      ? `${greeting()}, ${firstName}`
      : user.role === 'EMPLOYEE'
        ? `Your week, ${firstName}`
        : 'Dashboard'

  let body
  if (data.error) {
    body = (
      <Notice tone="danger">
        {data.error instanceof ApiRequestError
          ? data.error.message
          : 'Could not load the dashboard. Try again in a moment.'}
      </Notice>
    )
  } else if (!data.data) {
    body = (
      <p className={styles.muted} role="status">
        Loading…
      </p>
    )
  } else {
    const { dashboard, weeks } = data.data
    switch (dashboard.kind) {
      case 'CEO':
        body = <CeoView data={dashboard} weeks={weeks} />
        break
      case 'PROJECT_MANAGER':
        body = <PmView data={dashboard} weeks={weeks} />
        break
      case 'EMPLOYEE':
        body = <EmployeeView data={dashboard} weeks={weeks} />
        break
      case 'MARKETING_MANAGER':
        body = <MarketingView data={dashboard} weeks={weeks} />
        break
      case 'HR_MANAGER':
        body = <HrView data={dashboard} weeks={weeks} />
        break
      case 'SUPER_ADMIN':
        body = <AdminView data={dashboard} />
        break
    }
  }

  return (
    <div className={styles.page}>
      <PageHeader
        eyebrow={`${dateLine.format(new Date())} · ${ROLE_LABELS[user.role]}`}
        title={title}
        actions={
          <>
            {!isAdmin && (
              <SegmentedControl
                label="Period"
                options={[
                  { value: '7', label: '7 days' },
                  { value: '30', label: '30 days' },
                  { value: '90', label: '90 days' },
                ]}
                value={days}
                onChange={setDays}
              />
            )}
            {MANAGER_ROLES.includes(user.role) && (
              <Link className={styles.buttonLink} to="/meetings/new">
                + Schedule meeting
              </Link>
            )}
          </>
        }
      />
      {body}
    </div>
  )
}
