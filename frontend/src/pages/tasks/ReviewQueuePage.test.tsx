import { fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { login, logout } from '../../api/auth'
import { reviewQueue } from '../../api/tasks'
import { mockSettings, resetMockData } from '../../mocks/handlers'
import { renderApp } from '../../test/renderApp'

async function openAs(email: string) {
  const user = await login(email, 'password1')
  renderApp('/tasks/review', user)
  await screen.findByRole('heading', { name: 'Review queue' })
}

function details() {
  return screen.getByRole('region', { name: 'Task details' })
}

beforeEach(async () => {
  mockSettings.delayMs = 0
  resetMockData()
  await logout()
})

describe('ReviewQueuePage (SC-09)', () => {
  it('shows only tasks of meetings the user organizes', async () => {
    await openAs('pm@omis.test')
    expect(
      await screen.findByRole('button', { name: /Draft OpenAPI spec for wallet top-up/ }),
    ).toBeInTheDocument()
    expect(screen.queryByText('Send the detailed Ramzan campaign plan')).not.toBeInTheDocument()
  })

  it('lets the CEO review tasks of every meeting (BR-03)', async () => {
    await openAs('ceo@omis.test')
    await screen.findByRole('button', { name: /Draft OpenAPI spec/ })
    expect(
      screen.getByRole('button', { name: /Send the detailed Ramzan campaign plan/ }),
    ).toBeVisible()
  })

  it('shows the suggested owner, the owner after review and the source text', async () => {
    await openAs('pm@omis.test')
    const panel = await screen.findByRole('region', { name: 'Task details' })
    expect(within(panel).getByText('Suggested from the meeting').nextSibling).toHaveTextContent(
      'Hamza Raza',
    )
    expect(
      await within(panel).findByText(
        'I can draft the OpenAPI spec for the top-up endpoints by Friday.',
      ),
    ).toBeInTheDocument()
    expect(within(panel).getByText(/Spoken by Hamza Raza/)).toBeInTheDocument()
    expect(within(panel).getByText('AI-generated')).toBeInTheDocument()
  })

  it('plays the source passage from the recording (SC-09)', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    await openAs('pm@omis.test')
    const panel = await screen.findByRole('region', { name: 'Task details' })
    const button = await within(panel).findByRole('button', { name: /^Play the passage at/ })
    const player = within(panel).getByLabelText<HTMLAudioElement>('Source recording')
    fireEvent.click(button)
    const at = /at (\d+):(\d+):(\d+)/.exec(button.getAttribute('aria-label')!)!
    expect(player.currentTime).toBe(Number(at[1]) * 3600 + Number(at[2]) * 60 + Number(at[3]))
    expect(play).toHaveBeenCalled()
    play.mockRestore()
  })

  it('needs an owner before approving (BR-11)', async () => {
    await openAs('marketing@omis.test')
    await screen.findByRole('region', { name: 'Task details' })
    expect(within(details()).getByText(/could not tell who should do it/)).toBeInTheDocument()
    fireEvent.click(within(details()).getByRole('button', { name: 'Approve' }))
    expect(screen.getByText('Select an owner before approving.')).toBeInTheDocument()
  })

  it('edits, assigns and approves a task', async () => {
    await openAs('marketing@omis.test')
    await screen.findByRole('region', { name: 'Task details' })
    fireEvent.change(within(details()).getByLabelText('Title'), {
      target: { value: 'Send the Ramzan campaign plan' },
    })
    fireEvent.change(within(details()).getByLabelText('Owner'), { target: { value: 'u-mkt' } })
    expect(within(details()).getByText('Owner after review').nextSibling).toHaveTextContent(
      'Usman Tariq',
    )
    fireEvent.click(within(details()).getByRole('button', { name: 'Approve' }))

    expect(
      await screen.findByText(
        '“Send the Ramzan campaign plan” approved and assigned to Usman Tariq.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('No suggested tasks wait for your review.')).toBeInTheDocument()
  })

  it('rejects a task with a reason', async () => {
    await openAs('pm@omis.test')
    await screen.findByRole('region', { name: 'Task details' })
    fireEvent.click(within(details()).getByRole('button', { name: 'Reject' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Reason (optional)'), {
      target: { value: 'Already covered.' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject task' }))
    expect(await screen.findByText(/rejected\.$/)).toBeInTheDocument()
    expect(await reviewQueue()).toHaveLength(0)
  })

  it('approves selected tasks and lists the ones without an owner', async () => {
    await openAs('ceo@omis.test')
    await screen.findByRole('region', { name: 'Task details' })
    fireEvent.click(screen.getByRole('checkbox', { name: /Select Draft OpenAPI spec/ }))
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Select Send the detailed Ramzan campaign plan' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Approve selected (2)' }))

    expect(await screen.findByText('1 task approved.')).toBeInTheDocument()
    expect(
      screen.getByText(/Send the detailed Ramzan campaign plan: No owner selected/),
    ).toBeVisible()
  })

  it('is closed to employees', async () => {
    const user = await login('employee@omis.test', 'password1')
    renderApp('/tasks/review', user)
    expect(await screen.findByRole('heading', { name: 'No access' })).toBeInTheDocument()
  })
})
