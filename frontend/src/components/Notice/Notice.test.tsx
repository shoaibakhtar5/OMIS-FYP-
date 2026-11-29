import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import Notice from './Notice'

describe('Notice', () => {
  it('announces danger notices as alerts', () => {
    render(<Notice tone="danger">Wrong password</Notice>)
    expect(screen.getByRole('alert')).toHaveTextContent('Wrong password')
  })

  it('uses a polite status for other tones', () => {
    render(<Notice tone="warning">Recordings will be deleted</Notice>)
    expect(screen.getByRole('status')).toHaveTextContent('Recordings will be deleted')
  })
})
