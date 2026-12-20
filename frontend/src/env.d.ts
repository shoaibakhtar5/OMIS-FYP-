// Types for the environment variables read through import.meta.env.
// Values come from the .env file in the repo root (see .env.example).
interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
  /** Per endpoint group: "false" calls the real backend; anything else uses mock data. */
  readonly VITE_MOCK_AUTH?: string
  readonly VITE_MOCK_MEETINGS?: string
  readonly VITE_MOCK_RECORDINGS?: string
  readonly VITE_MOCK_TASKS?: string
  readonly VITE_MOCK_DASHBOARD?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
