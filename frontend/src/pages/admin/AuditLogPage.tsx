import PageHeader from '../../components/PageHeader/PageHeader'
import styles from './admin.module.css'
import AuditLogCard from './AuditLogCard'

/** Full audit log, reached from the sidebar. */
export default function AuditLogPage() {
  return (
    <div className={styles.page}>
      <PageHeader eyebrow="Your organization" title="Audit log" />
      <AuditLogCard defaultPeriod="30" limit={100} />
    </div>
  )
}
