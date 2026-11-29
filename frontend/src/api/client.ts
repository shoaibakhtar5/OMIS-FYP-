import { handleMockRequest } from '../mocks/handlers'
import { API_BASE_URL, USE_MOCKS } from './config'
import {
  buildPath,
  buildQuery,
  type Endpoint,
  type HttpMethod,
  type RequestOf,
  type ResponseOf,
} from './endpoints'
import { ApiRequestError } from './errors'
import { clearTokens, getAccessToken, refreshAccessToken } from './tokens'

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

/**
 * Creates the function every API module uses to talk to the backend.
 * - Mock mode: answers from src/mocks without any network call.
 * - Real mode: fetch with JSON and the access token. On 401 it tries one
 *   token refresh, then retries once; if that fails the tokens are cleared.
 */
export function createApiClient({ useMocks, baseUrl, fetchFn = fetch }: ApiClientConfig) {
  async function send(path: string, { method = 'GET', body }: RequestOptions): Promise<Response> {
    const isForm = body instanceof FormData
    const headers: Record<string, string> = { Accept: 'application/json' }
    // For FormData the browser sets the multipart Content-Type with its boundary.
    if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json'
    const token = getAccessToken()
    if (token) headers.Authorization = `Bearer ${token}`

    return fetchFn(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    })
  }

  return async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    if (useMocks) {
      return handleMockRequest(options.method ?? 'GET', path, options.body, getAccessToken()) as T
    }

    let response = await send(path, options)

    if (response.status === 401 && (await refreshAccessToken())) {
      response = await send(path, options)
    }

    if (response.status === 401) {
      clearTokens()
    }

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
}

/** The client used by the app, configured from the env variables. */
export const apiRequest = createApiClient({ useMocks: USE_MOCKS, baseUrl: API_BASE_URL })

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
