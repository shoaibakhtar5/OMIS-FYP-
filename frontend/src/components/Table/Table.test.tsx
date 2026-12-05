import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import Table, { type TableColumn } from './Table'

interface Row {
  id: string
  title: string
}

const columns: TableColumn<Row>[] = [
  { key: 'title', header: 'Title' },
  { key: 'actions', header: 'Actions', render: (row) => <button>Open {row.title}</button> },
]

describe('Table', () => {
  it('renders a row per item, using render() when given', () => {
    render(
      <Table
        columns={columns}
        rows={[{ id: '1', title: 'Sprint review' }]}
        getRowKey={(r) => r.id}
      />,
    )
    expect(screen.getByRole('columnheader', { name: 'Title' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Sprint review' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open Sprint review' })).toBeInTheDocument()
  })

  it('shows the empty message when there are no rows', () => {
    render(<Table columns={columns} rows={[]} getRowKey={(r) => r.id} emptyMessage="No meetings" />)
    expect(screen.getByText('No meetings')).toBeInTheDocument()
  })

  it('marks wide-only columns so they can give way on smaller screens', () => {
    render(
      <Table
        columns={[
          { key: 'name', header: 'Name' },
          { key: 'team', header: 'Team', wideOnly: true },
        ]}
        rows={[{ name: 'Ayesha', team: 'Management' }]}
        getRowKey={(row) => row.name}
      />,
    )
    const team = screen.getByRole('columnheader', { name: 'Team' })
    const name = screen.getByRole('columnheader', { name: 'Name' })
    expect(team.className).toMatch(/wideOnly/)
    expect(name.className).not.toMatch(/wideOnly/)
    expect(screen.getByRole('cell', { name: 'Management' }).className).toMatch(/wideOnly/)
  })

  it('lets keyboard users focus a captioned table to scroll it', () => {
    render(
      <Table
        caption="Users of the organization"
        columns={[{ key: 'name', header: 'Name' }]}
        rows={[{ name: 'Ayesha' }]}
        getRowKey={(row) => row.name}
      />,
    )
    const region = screen.getByRole('region', { name: 'Users of the organization' })
    expect(region).toHaveAttribute('tabindex', '0')
  })
})
