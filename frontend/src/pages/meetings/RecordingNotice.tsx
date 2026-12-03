import Notice from '../../components/Notice/Notice'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { recordingNoticeText } from '../../lib/meetings'

/**
 * The recording notice every participant reads before entering a meeting
 * (BR-05). The text is the organization's own, from its settings (UC-06).
 */
export default function RecordingNotice() {
  const { user } = useCurrentUser()
  return (
    <Notice tone="warning">
      <strong>This meeting is recorded.</strong> {recordingNoticeText(user)}
    </Notice>
  )
}
