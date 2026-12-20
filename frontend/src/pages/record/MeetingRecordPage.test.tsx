import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout } from '../../api/auth'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { MOCK_USERS } from '../../mocks/users'
import { renderApp } from '../../test/renderApp'

async function openAs(email: string, path: string) {
  const user = await login(email, 'password1')
  renderApp(path, user)
}

async function openTab(name: RegExp | string) {
  fireEvent.click(await screen.findByRole('tab', { name }))
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  mockSettings.failAnalysisRuns = false
  resetMockData()
  await logout()
})

describe('running the analysis again (EP-26, FR-MA-09)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  /** The organizer confirms, then the status is polled until the meeting is Ready. */
  async function runAgain() {
    await openAs('pm@omis.test', '/meetings/m-1')
    expect(await screen.findByText(/Analysis run 1/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Run analysis again' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Run again' }))
    expect(await screen.findByRole('region', { name: 'Processing status' })).toBeInTheDocument()
    // The first poll answers Analyzing; the next one, 5 seconds later, Ready.
    expect(await screen.findByText(/Writing the summary, decisions, risks/)).toBeInTheDocument()
    await vi.advanceTimersByTimeAsync(6000)
    // Ready: the status disappears and the record loads again.
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Processing status' })).not.toBeInTheDocument(),
    )
  }

  it('shows the new run once the meeting is Ready again', async () => {
    await runAgain()
    expect(await screen.findByText(/Analysis run 2/)).toBeInTheDocument()
    expect(screen.queryByText(/could not be run again/)).not.toBeInTheDocument()
  })

  it('says so when the run failed and the previous analysis is kept', async () => {
    mockSettings.failAnalysisRuns = true
    await runAgain()
    expect(await screen.findByText(/could not be run again/)).toBeInTheDocument()
    expect(screen.getByText(/Analysis run 1/)).toBeInTheDocument()
  })

  it('is offered only to the organizer', async () => {
    await openAs('ceo@omis.test', '/meetings/m-1')
    await screen.findByText(/Sprint 13 closed/)
    expect(screen.queryByRole('button', { name: 'Run analysis again' })).not.toBeInTheDocument()
  })
})

describe('MeetingRecordPage (SC-07)', () => {
  it('shows the summary with the AI-generated label (UI-04)', async () => {
    await openAs('pm@omis.test', '/meetings/m-1')
    expect(await screen.findByRole('heading', { name: 'PayLink sprint 14 planning' })).toBeVisible()
    expect(await screen.findByText(/Sprint 13 closed with 21 of 24 points/)).toBeInTheDocument()
    expect(screen.getAllByText('AI-generated').length).toBeGreaterThan(0)
    expect(screen.getByRole('tab', { name: 'Decisions 2' })).toBeInTheDocument()
  })

  it('plays the recording from a passage when its time is clicked', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    await openAs('pm@omis.test', '/meetings/m-1?tab=transcript')
    const player = await screen.findByLabelText<HTMLAudioElement>('Meeting recording')
    fireEvent.click(await screen.findByRole('button', { name: 'Play from 00:00:42' }))
    expect(player.currentTime).toBe(42)
    expect(play).toHaveBeenCalled()
    play.mockRestore()
  })

  it('names the speakers directly in a live meeting', async () => {
    await openAs('pm@omis.test', '/meetings/m-1?tab=transcript')
    const row = await screen.findByTestId('segment-m-1-s2')
    expect(within(row).getByText('Hamza Raza')).toBeInTheDocument()
    expect(within(row).queryByText('unconfirmed')).not.toBeInTheDocument()
    expect(within(row).getByText('English')).toBeInTheDocument()
    expect(screen.queryByText(/^Speaker \d/)).not.toBeInTheDocument()
    expect(within(screen.getByTestId('segment-m-1-s7')).getByText('Overlap')).toBeInTheDocument()
    expect(
      within(screen.getByTestId('segment-m-1-s6')).getByText('Low confidence'),
    ).toBeInTheDocument()
  })

  it('shows voice labels for an upload that is not mapped yet', async () => {
    await openAs('ceo@omis.test', '/meetings/m-2?tab=transcript')
    const row = await screen.findByTestId('segment-m-2-s1')
    expect(within(row).getByText('Speaker 1')).toBeInTheDocument()
    expect(within(row).getByText('unconfirmed')).toBeInTheDocument()
    expect(within(row).getByText('Mixed')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Map speakers' })).toBeInTheDocument()
  })

  it('lets the browser pick the direction of mixed English and Urdu passages', async () => {
    await openAs('ceo@omis.test', '/meetings/m-2?tab=transcript')
    const row = await screen.findByTestId('segment-m-2-s1')
    const text = row.querySelector('p') as HTMLElement
    expect(text).toHaveAttribute('dir', 'auto')
    expect(text).not.toHaveAttribute('lang')
  })

  it('shows Urdu passages right to left', async () => {
    await openAs('marketing@omis.test', '/meetings/m-3?tab=transcript')
    const row = await screen.findByTestId('segment-m-3-s1')
    const text = within(row).getByText(/رمضان مہم/)
    expect(text).toHaveAttribute('dir', 'rtl')
    expect(text).toHaveAttribute('lang', 'ur')
    expect(within(row).getByText('Urdu')).toBeInTheDocument()
  })

  it('highlights the source passages of a decision', async () => {
    await openAs('pm@omis.test', '/meetings/m-1')
    await openTab('Decisions 2')
    const decision = (
      await screen.findByText('Freeze the wallet top-up API in sprint 14.')
    ).closest('li') as HTMLElement
    expect(within(decision).getByText('00:00:56')).toBeInTheDocument()
    fireEvent.click(within(decision).getByRole('button', { name: 'Show in transcript' }))

    expect(screen.getByRole('tab', { name: 'Transcript' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText(/Showing the passages behind/)).toBeInTheDocument()
    expect(screen.getByTestId('segment-m-1-s4')).toHaveAttribute('aria-current', 'true')
    expect(screen.getByTestId('segment-m-1-s1')).not.toHaveAttribute('aria-current')

    fireEvent.click(screen.getByRole('button', { name: 'Clear highlight' }))
    expect(screen.getByTestId('segment-m-1-s4')).not.toHaveAttribute('aria-current')
  })

  it('highlights the source passages of a task', async () => {
    await openAs('pm@omis.test', '/meetings/m-1?tab=tasks')
    const task = (await screen.findByText('Fix OTP timeout on Android')).closest(
      'li',
    ) as HTMLElement
    fireEvent.click(within(task).getByRole('button', { name: 'Show in transcript' }))
    expect(screen.getByTestId('segment-m-1-s2')).toHaveAttribute('aria-current', 'true')
    expect(screen.getByTestId('segment-m-1-s3')).toHaveAttribute('aria-current', 'true')
  })

  it('tells the reviewer about suggested tasks and hides rejected ones', async () => {
    await openAs('pm@omis.test', '/meetings/m-1?tab=tasks')
    expect(await screen.findByText(/1 suggested task waits for review/)).toBeInTheDocument()
    expect(screen.queryByText('Move CI to a new provider')).not.toBeInTheDocument()
  })

  it('labels a suggested task AI-generated, but not a reviewed one (UI-04)', async () => {
    await openAs('pm@omis.test', '/meetings/m-1?tab=tasks')
    await screen.findByText(/1 suggested task waits for review/)
    const items = within(screen.getByRole('tabpanel')).getAllByRole('listitem')
    const suggested = items.filter((li) => within(li).queryByText('Suggested'))
    const reviewed = items.filter((li) => !within(li).queryByText('Suggested'))
    expect(suggested.length).toBeGreaterThan(0)
    expect(reviewed.length).toBeGreaterThan(0)
    suggested.forEach((li) => expect(within(li).getByText('AI-generated')).toBeInTheDocument())
    reviewed.forEach((li) => expect(within(li).queryByText('AI-generated')).toBeNull())
  })

  it('does not offer speaker mapping for a live meeting', async () => {
    await openAs('pm@omis.test', '/meetings/m-1')
    await screen.findByText(/Sprint 13 closed/)
    expect(screen.queryByRole('link', { name: 'Map speakers' })).not.toBeInTheDocument()
  })

  it('shows the processing status while the record is not ready', async () => {
    await openAs('ceo@omis.test', '/meetings/m-2')
    expect(await screen.findByRole('region', { name: 'Processing status' })).toBeInTheDocument()
    expect(
      await screen.findByText(/summary, decisions and risks appear here once the analysis/),
    ).toBeInTheDocument()
  })

  it('lets HR open a meeting they took part in (SRS Table 15)', async () => {
    await openAs('hr@omis.test', '/meetings/m-4')
    expect(await screen.findByText(/This meeting is live/)).toBeInTheDocument()
  })

  it('keeps HR out of a meeting they did not take part in', async () => {
    await openAs('hr@omis.test', '/meetings/m-1?tab=transcript')
    // The server answers 403: the page says so plainly (no access page).
    expect(await screen.findByRole('heading', { name: 'No access' })).toBeInTheDocument()
    expect(screen.queryByTestId('segment-m-1-s1')).not.toBeInTheDocument()
  })

  it('keeps the Super Admin out of every transcript (BR-07)', () => {
    renderApp('/meetings/m-1?tab=transcript', MOCK_USERS.SUPER_ADMIN)
    expect(screen.getByRole('heading', { name: 'No access' })).toBeInTheDocument()
  })
})
