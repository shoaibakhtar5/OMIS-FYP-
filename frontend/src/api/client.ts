import { handleMockRequest } from '../mocks/handlers'
import { getLastActivity, IDLE_LIMIT_MS, idleMs, noteActivity } from './activity'
import type { TokenPair } from '../types'
import { API_BASE_URL, isMocked } from './config'
import {
  buildPath,
  buildQuery,
  ENDPOINTS,
  type Endpoint,
  type HttpMethod,
  type RequestOf,
  type ResponseOf,
} from './endpoints'
import { ApiRequestError, isSuspended, NETWORK_ERROR_STATUS } from './errors'
import {
  endSession,
  getAccessToken,
  getAccessTokenExpiry,
  getRefreshToken,
  onSessionEnd,
  setTokens,
} from './tokens'

export interface RequestOptions {
  method?: HttpMethod
  /** Plain objects are sent as JSON; a Blob is sent as raw bytes (upload chunks). */
  body?: unknown
}

export interface ApiClientConfig {
  /** True or false for every request, or a per-request choice (isMocked in config.ts). */
  useMocks: boolean | ((method: string, path: string) => boolean)
  baseUrl: string
  /** Swappable for tests. */
  fetchFn?: typeof fetch
}

/** Refresh this long before the access token expires. */
const REFRESH_MARGIN_MS = 60_000

/** How often to check whether the user has gone idle. */
const IDLE_CHECK_MS = 10_000

/**
 * Creates the client every API module uses to talk to the backend.
 * - Mocked paths are answered from src/mocks; real ones use fetch with JSON.
 * - The access token is sent as a bearer token.
 * - On 401 it refreshes the tokens once (one refresh at a time) and retries.
 *   If that fails the session ends with reason "expired".
 * - When the server says the organization is suspended, the session ends
 *   with reason "suspended" (docs/ISSUES.md #23).
 * - A timer refreshes the tokens shortly before the access token expires,
 *   but only if the user did something since the last token (NFR-SEC-14).
 * - After 30 minutes without user activity the session ends as "expired".
 */
export function createApiClient({
  useMocks: mockChoice,
  baseUrl,
  fetchFn = fetch,
}: ApiClientConfig) {
  async function sendOnce<T>(path: string, options: RequestOptions, token: string | null) {
    const { method = 'GET', body } = options
    const mocked = typeof mockChoice === 'function' ? mockChoice(method, path) : mockChoice
    if (mocked) return (await handleMockRequest(method, path, body, token)) as T

    const isBinary = body instanceof Blob
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (body !== undefined) {
      headers['Content-Type'] = isBinary ? 'application/octet-stream' : 'application/json'
    }
    if (token) headers.Authorization = `Bearer ${token}`

    let response: Response
    try {
      response = await fetchFn(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : isBinary ? body : JSON.stringify(body),
      })
    } catch {
      // fetch fails without a response when there is no connection, the server
      // is down, or CORS blocks it. userMessage (errors.ts) explains it.
      throw new ApiRequestError(
        NETWORK_ERROR_STATUS,
        'NETWORK_ERROR',
        'Could not reach the server.',
      )
    }

    if (!response.ok) {
      const data = await response.json().catch(() => null)
      // Contract error body is { code, message }. FastAPI's default { detail } is
      // accepted too so framework errors still show a readable message.
      const code = data?.code ?? 'HTTP_' + response.status
      const message = data?.message ?? data?.detail ?? response.statusText
      throw new ApiRequestError(response.status, String(code), String(message), data?.details)
    }

    if (response.status === 204) return undefined as T
    return (await response.json()) as T
  }

  let refreshing: Promise<boolean> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let idleWatch: ReturnType<typeof setInterval> | undefined
  let tokenAt = 0

  function scheduleRefresh() {
    clearTimeout(timer)
    tokenAt = Date.now()
    watchIdle()
    const delay = Math.max(getAccessTokenExpiry() - Date.now() - REFRESH_MARGIN_MS, 5_000)
    timer = setTimeout(() => {
      if (!getRefreshToken()) return
      // An idle user is not kept signed in: the token is left to lapse, and
      // the next request refreshes it on demand if the server still allows.
      if (getLastActivity() < tokenAt) return
      void refresh().then((ok) => {
        if (!ok) endIfStillSignedIn()
      })
    }, delay)
  }

  /** Ends the session after IDLE_LIMIT_MS without user activity. */
  function watchIdle() {
    if (idleWatch) return
    idleWatch = setInterval(() => {
      if (getRefreshToken() && idleMs() >= IDLE_LIMIT_MS) endSession('expired')
    }, IDLE_CHECK_MS)
  }

  onSessionEnd(() => {
    clearTimeout(timer)
    clearInterval(idleWatch)
    idleWatch = undefined
  })

  /**
   * Ends the session as expired, unless it already ended (for example as
   * suspended), so the first reason is the one the user sees.
   */
  function endIfStillSignedIn() {
    if (getRefreshToken()) endSession('expired')
  }

  /** Swaps the refresh token for a new pair. Parallel callers share one request. */
  function refresh(): Promise<boolean> {
    const refreshToken = getRefreshToken()
    if (!refreshToken) return Promise.resolve(false)
    refreshing ??= sendOnce<TokenPair>(
      ENDPOINTS.refresh.path,
      { method: 'POST', body: { refreshToken } },
      null,
    )
      .then((tokens) => {
        setTokens(tokens)
        scheduleRefresh()
        return true
      })
      .catch((error) => {
        if (isSuspended(error)) endSession('suspended')
        return false
      })
      .finally(() => {
        refreshing = null
      })
    return refreshing
  }

  /** Stores the tokens from login and starts the refresh timer. */
  function startSession(tokens: TokenPair) {
    noteActivity() // signing in counts as activity
    setTokens(tokens)
    scheduleRefresh()
  }

  async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    try {
      return await sendOnce<T>(path, options, getAccessToken())
    } catch (error) {
      // A signed-in user whose organization was suspended is signed out.
      if (isSuspended(error) && getRefreshToken()) endSession('suspended')
      // A 401 from /auth/* means wrong credentials, not an expired session.
      const expired =
        error instanceof ApiRequestError && error.status === 401 && !path.startsWith('/auth/')
      if (!expired) throw error
      if (await refresh()) return sendOnce<T>(path, options, getAccessToken())
      endIfStillSignedIn()
      throw error
    }
  }

  return { request, refresh, startSession }
}

/** The client used by the app, configured from the env variables. */
export const apiClient = createApiClient({
  useMocks: (method, path) => isMocked(method, path),
  baseUrl: API_BASE_URL,
})
export const apiRequest = apiClient.request

export interface CallOptions<Req> {
  /** Values for the {name} placeholders in the path. */
  params?: Record<string, string>
  /** Query parameters for GET, the body for every other method. */
  input?: Req
}

/**
 * Calls one endpoint from ENDPOINTS with the right method, path and types.
 * Example: callEndpoint(ENDPOINTS.getMeeting, { params: { id } })
 */
export function callEndpoint<E extends Endpoint<unknown, unknown>>(
  endpoint: E,
  { params, input }: CallOptions<RequestOf<E>> = {},
): Promise<ResponseOf<E>> {
  const path = buildPath(endpoint.path, params)

  if (endpoint.method === 'GET') {
    return apiRequest<ResponseOf<E>>(path + buildQuery(input ?? undefined))
  }

  return apiRequest<ResponseOf<E>>(path, { method: endpoint.method, body: input ?? undefined })
}
