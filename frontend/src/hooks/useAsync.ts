import { useCallback, useEffect, useState } from 'react'

interface AsyncState<T> {
  data: T | null
  error: unknown
  loading: boolean
}

/**
 * Runs a loader (usually an API call) on mount and whenever `reload` is
 * called. `setData` lets a page update the result after a change, e.g.
 * replace one user in a list, without loading everything again.
 * Wrap `load` in useCallback so it only changes when its inputs change.
 */
export function useAsync<T>(load: () => Promise<T>) {
  const [state, setState] = useState<AsyncState<T>>({ data: null, error: null, loading: true })
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let active = true
    load()
      .then((data) => {
        if (active) setState({ data, error: null, loading: false })
      })
      .catch((error: unknown) => {
        if (active) setState((current) => ({ ...current, error, loading: false }))
      })
    return () => {
      active = false
    }
  }, [load, version])

  const reload = useCallback(() => {
    setState((current) => ({ ...current, loading: true }))
    setVersion((v) => v + 1)
  }, [])

  const setData = useCallback((update: (current: T | null) => T) => {
    setState((current) => ({ ...current, data: update(current.data) }))
  }, [])

  return { ...state, reload, setData }
}
