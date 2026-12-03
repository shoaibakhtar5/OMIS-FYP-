import { fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout } from '../../api/auth'
import {
  getMeeting,
  getRecordingStatus,
  getTranscript,
  saveSpeakerMapping,
} from '../../api/meetings'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

async function openAs(email: string, meetingId: string) {
  const user = await login(email, 'password1')
  renderApp(`/meetings/${meetingId}/speakers`, user)
  await screen.findByRole('heading', { name: 'Who is speaking?' })
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('SpeakerMappingPage (SC-08)', () => {
  it('lists each voice with sample passages', async () => {
    await openAs('ceo@omis.test', 'm-2')
    expect(await screen.findByText('The system found 3 voices.', { exact: false })).toBeVisible()
    const row = screen.getByText('Speaker 1').closest('tr') as HTMLElement
    expect(within(row).getByText(/onboarding timeline final/)).toBeInTheDocument()
    expect(within(row).getByLabelText('Who is Speaker 1?')).toBeInTheDocument()
  })

  it('plays a voice sample from the uploaded recording (SC-08)', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    await openAs('ceo@omis.test', 'm-2')
    const buttons = await screen.findAllByRole('button', { name: /^Play Speaker 1 at/ })
    const player = screen.getByLabelText<HTMLAudioElement>('Uploaded recording')
    fireEvent.click(buttons[0])
    const [, h, m, sec] = /at (\d+):(\d+):(\d+)/.exec(buttons[0].getAttribute('aria-label')!)!
    expect(player.currentTime).toBe(Number(h) * 3600 + Number(m) * 60 + Number(sec))
    expect(play).toHaveBeenCalled()
    play.mockRestore()
  })

  it('asks for a choice for every voice before confirming', async () => {
    await openAs('ceo@omis.test', 'm-2')
    await screen.findByLabelText('Who is Speaker 1?')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and continue' }))
    expect(screen.getAllByText('Choose a participant or Unknown.')).toHaveLength(3)
  })

  it('saves the mapping and the transcript shows the names', async () => {
    await openAs('ceo@omis.test', 'm-2')
    fireEvent.change(await screen.findByLabelText('Who is Speaker 1?'), {
      target: { value: 'u-ceo' },
    })
    fireEvent.change(screen.getByLabelText('Who is Speaker 2?'), { target: { value: 'u-mkt' } })
    fireEvent.change(screen.getByLabelText('Who is Speaker 3?'), {
      target: { value: '__unknown' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and continue' }))

    expect(await screen.findByText('Speakers saved. The analysis runs now.')).toBeInTheDocument()
    const transcript = await getTranscript('m-2')
    expect(transcript.items[0].speakerUserId).toBe('u-ceo')
    expect(transcript.items[3].speakerUserId).toBeNull()
    expect((await getRecordingStatus('r-2')).status).toBe('ANALYZING')
  })

  it('can skip the mapping', async () => {
    await openAs('ceo@omis.test', 'm-2')
    await screen.findByLabelText('Who is Speaker 1?')
    fireEvent.click(screen.getByRole('button', { name: 'Skip mapping' }))
    expect(
      await screen.findByText('Mapping skipped. The speaker names stay unconfirmed.'),
    ).toBeInTheDocument()
  })

  it('is hidden for a live meeting', async () => {
    await openAs('pm@omis.test', 'm-1')
    expect(await screen.findByText(/Live meetings need no speaker mapping/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm and continue' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Who is Speaker/)).not.toBeInTheDocument()
  })

  it('is only for the organizer', async () => {
    await openAs('marketing@omis.test', 'm-2')
    expect(
      await screen.findByText('Only the organizer of this meeting can match the speakers.'),
    ).toBeInTheDocument()
  })

  it('says a Ready recording is already matched, as the server refuses a correction (ISSUES #26)', async () => {
    await login('ceo@omis.test', 'password1')
    await saveSpeakerMapping('m-2', { mappings: [], skip: true })
    const meeting = await getMeeting('m-2')
    await getRecordingStatus(meeting.recording!.id) // the mock moves Analyzing to Ready
    await logout()

    await openAs('ceo@omis.test', 'm-2')
    expect(await screen.findByText(/already matched/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm and continue' })).not.toBeInTheDocument()
  })
})
