import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useAsync } from './useAsync'

describe('useAsync', () => {
  it('loads data and can reload it', async () => {
    const load = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(2)
    const { result } = renderHook(() => useAsync(load))
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.data).toBe(1))

    act(() => result.current.reload())
    await waitFor(() => expect(result.current.data).toBe(2))
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('keeps the error when loading fails', async () => {
    const { result } = renderHook(() => useAsync(() => Promise.reject(new Error('offline'))))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBeInstanceOf(Error)
  })
})
