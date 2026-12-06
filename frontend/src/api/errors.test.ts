import { describe, expect, it, vi } from 'vitest'
import { createApiClient } from './client'
import { ApiRequestError, isTemporary, NETWORK_ERROR_STATUS, userMessage } from './errors'

const FALLBACK = 'Could not save.'

describe('userMessage', () => {
  it('asks the user to check the connection when the server was not reached', () => {
    const error = new ApiRequestError(NETWORK_ERROR_STATUS, 'NETWORK_ERROR', 'x')
    expect(userMessage(error, FALLBACK)).toMatch(/Check your connection/)
  })

  it('says the session ended on a 401', () => {
    const error = new ApiRequestError(401, 'UNAUTHORIZED', 'Token expired')
    expect(userMessage(error, FALLBACK)).toBe('Your session has ended. Log in again.')
  })

  it("keeps the server's own reason for 403, 404 and 409", () => {
    expect(
      userMessage(new ApiRequestError(403, 'FORBIDDEN', 'Only the organizer.'), FALLBACK),
    ).toBe('Only the organizer.')
    expect(userMessage(new ApiRequestError(404, 'NOT_FOUND', 'No such meeting.'), FALLBACK)).toBe(
      'No such meeting.',
    )
    expect(
      userMessage(new ApiRequestError(409, 'INVALID_STATE', 'The meeting has started.'), FALLBACK),
    ).toBe('The meeting has started.')
  })

  it('uses a plain message when the server sent only an HTTP status', () => {
    expect(userMessage(new ApiRequestError(403, 'HTTP_403', 'Forbidden'), FALLBACK)).toBe(
      'You are not allowed to do this.',
    )
    expect(userMessage(new ApiRequestError(404, 'HTTP_404', 'Not Found'), FALLBACK)).toMatch(
      /not found/,
    )
    expect(userMessage(new ApiRequestError(409, 'HTTP_409', 'Conflict'), FALLBACK)).toMatch(
      /Reload the page/,
    )
  })

  it('names the fields of a 422 validation error', () => {
    const error = new ApiRequestError(422, 'VALIDATION_ERROR', 'String too short', {
      errors: [
        { field: 'title', message: 'String too short' },
        { field: 'dueDate', message: 'Invalid date' },
      ],
    })
    expect(userMessage(error, FALLBACK)).toBe('Check these fields and try again: title, dueDate.')
    const plain = new ApiRequestError(422, 'VALIDATION_ERROR', 'Enter a title.')
    expect(userMessage(plain, FALLBACK)).toBe('Enter a title.')
  })

  it('never shows the text of a server fault', () => {
    const error = new ApiRequestError(500, 'INTERNAL_ERROR', 'psycopg.OperationalError')
    expect(userMessage(error, FALLBACK)).toBe(
      'The OMIS server had a problem. Try again in a minute.',
    )
  })

  it('uses the fallback for anything that is not an API error', () => {
    expect(userMessage(new Error('boom'), FALLBACK)).toBe(FALLBACK)
  })
})

describe('isTemporary', () => {
  it('is true only for no connection and server faults', () => {
    expect(isTemporary(new ApiRequestError(0, 'NETWORK_ERROR', ''))).toBe(true)
    expect(isTemporary(new ApiRequestError(503, 'DATABASE_UNAVAILABLE', ''))).toBe(true)
    expect(isTemporary(new ApiRequestError(404, 'NOT_FOUND', ''))).toBe(false)
    expect(isTemporary(new Error('x'))).toBe(false)
  })
})

describe('the client', () => {
  it('turns a failed fetch into a network error', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const { request } = createApiClient({ useMocks: false, baseUrl: 'http://api.test', fetchFn })
    const error = (await request('/auth/login', { method: 'POST', body: {} }).catch(
      (e: unknown) => e,
    )) as ApiRequestError
    expect(error).toBeInstanceOf(ApiRequestError)
    expect(error.status).toBe(NETWORK_ERROR_STATUS)
    expect(error.code).toBe('NETWORK_ERROR')
  })
})
