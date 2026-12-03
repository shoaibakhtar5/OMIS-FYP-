import { useState } from 'react'
import { Link } from 'react-router'
import PageHeader from '../../components/PageHeader/PageHeader'
import SegmentedControl from '../../components/SegmentedControl/SegmentedControl'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { greeting } from '../../lib/dashboard'
import { MANAGER_ROLES, ROLE_LABELS, type DashboardQuery } from '../../types'
import styles from './dashboard.module.css'
import { CeoView, EmployeeView, HrView, MarketingView, PmView } from './RoleDashboards'

type Days = '7' | '30' | '90'

const dateLine = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'Asia/Karachi',
})

/**
 * SC-03 Dashboard: the widgets of the user's role (SRS Table 17). Each
 * widget loads on its own. The platform Super Admin has no dashboard; the
 * route sends them to Organizations.
 */
export default function DashboardPage() {
  const { user } = useCurrentUser()
  const [days, setDays] = useState<Days>('30')

  if (!user) return null
  const query: DashboardQuery = { days: Number(days) as DashboardQuery['days'] }
  const firstName = user.name.split(' ')[0]
  const title =
    user.role === 'CEO'
      ? `${greeting()}, ${firstName}`
      : user.role === 'EMPLOYEE'
        ? `Your week, ${firstName}`
        : 'Dashboard'

  let body = null
  switch (user.role) {
    case 'CEO':
      body = <CeoView query={query} />
      break
    case 'PROJECT_MANAGER':
      body = <PmView query={query} />
      break
    case 'EMPLOYEE':
      body = <EmployeeView query={query} />
      break
    case 'MARKETING_MANAGER':
      body = <MarketingView query={query} />
      break
    case 'HR_MANAGER':
      body = <HrView query={query} />
      break
  }

  return (
    <div className={styles.page}>
      <PageHeader
        eyebrow={`${dateLine.format(new Date())} · ${ROLE_LABELS[user.role]}`}
        title={title}
        actions={
          <>
            {/* Limits the time-based widgets (FR-DB-11, Extended). */}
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
