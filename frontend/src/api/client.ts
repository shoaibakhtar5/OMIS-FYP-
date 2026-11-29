import { handleMockRequest } from '../mocks/handlers'
import type { TokenPair } from '../types'
import { API_BASE_URL, USE_MOCKS } from './config'
import {
  buildPath,
  buildQuery,
  ENDPOINTS,
  type Endpoint,
  type HttpMethod,
  type RequestOf,
  type ResponseOf,
} from './endpoints'
import { ApiRequestError } from './errors'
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
  /** Plain objects are sent as JSON, FormData as multipart. */
  body?: unknown
}

export interface ApiClientConfig {
  useMocks: boolean
  baseUrl: string
  /** Swappable for tests. */
  fetchFn?: typeof fetch
}

/** Refresh this long before the access token expires. */
const REFRESH_MARGIN_MS = 60_000

/**
 * Creates the client every API module uses to talk to the backend.
 * - Mock mode answers from src/mocks; real mode uses fetch with JSON.
 * - The access token is sent as a bearer token.
 * - On 401 it refreshes the tokens once (one refresh at a time) and retries.
 *   If that fails the session ends with reason "expired".
 * - A timer refreshes the tokens shortly before the access token expires.
 */
export function createApiClient({ useMocks, baseUrl, fetchFn = fetch }: ApiClientConfig) {
  async function sendOnce<T>(path: string, options: RequestOptions, token: string | null) {
    const { method = 'GET', body } = options
    if (useMocks) return (await handleMockRequest(method, path, body, token)) as T

    const isForm = body instanceof FormData
    const headers: Record<string, string> = { Accept: 'application/json' }
    // For FormData the browser sets the multipart Content-Type with its boundary.
    if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json'
    if (token) headers.Authorization = `Bearer ${token}`

    const response = await fetchFn(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    })

    if (!response.ok) {
      const data = await response.json().catch(() => null)
      // Contract error body is { code, message }. FastAPI's default { detail } is
      // accepted too so framework errors still show a readable message.
      const code = data?.code ?? 'HTTP_' + response.status
      const message = data?.message ?? data?.detail ?? response.statusText
      throw new ApiRequestError(response.status, String(code), String(message))
    }

    if (response.status === 204) return undefined as T
    return (await response.json()) as T
  }

  let refreshing: Promise<boolean> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  function scheduleRefresh() {
    clearTimeout(timer)
    const delay = Math.max(getAccessTokenExpiry() - Date.now() - REFRESH_MARGIN_MS, 5_000)
    timer = setTimeout(() => {
      if (!getRefreshToken()) return
      void refresh().then((ok) => {
        if (!ok) endSession('expired')
      })
    }, delay)
  }

  onSessionEnd(() => clearTimeout(timer))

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
      .catch(() => false)
      .finally(() => {
        refreshing = null
      })
    return refreshing
  }

  /** Stores the tokens from login or register and starts the refresh timer. */
  function startSession(tokens: TokenPair, remember: boolean) {
    setTokens(tokens, remember)
    scheduleRefresh()
  }

  async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    try {
      return await sendOnce<T>(path, options, getAccessToken())
    } catch (error) {
      // A 401 from /auth/* means wrong credentials, not an expired session.
      const expired =
        error instanceof ApiRequestError && error.status === 401 && !path.startsWith('/auth/')
      if (!expired) throw error
      if (await refresh()) return sendOnce<T>(path, options, getAccessToken())
      endSession('expired')
      throw error
    }
  }

  return { request, refresh, startSession }
}

/** The client used by the app, configured from the env variables. */
export const apiClient = createApiClient({ useMocks: USE_MOCKS, baseUrl: API_BASE_URL })
export const apiRequest = apiClient.request

export interface CallOptions<Req> {
  /** Values for the {name} placeholders in the path. */
  params?: Record<string, string>
  /** Query parameters for GET, the body for every other method. */
  input?: Req
}

function toFormData(input: object): FormData {
  const form = new FormData()
  for (const [key, value] of Object.entries(input)) {
    form.append(key, value instanceof Blob ? value : String(value))
  }
  return form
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

  // Mock mode keeps the plain object so the fake backend can read the fields.
  const body =
    endpoint.multipart && input && !USE_MOCKS ? toFormData(input as object) : (input ?? undefined)
  return apiRequest<ResponseOf<E>>(path, { method: endpoint.method, body })
}
