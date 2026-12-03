import { describe, expect, it } from 'vitest'

/*
  Lint-style checks over the source code (NFR-SEC): tokens, passwords and
  personal data never go to localStorage, logs or URLs, and no text is put
  into the page as HTML (React escapes all text, including transcripts and
  tasks, as long as nothing bypasses it). Test files are skipped.
*/

const SOURCES = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** [file, line number, line] for every source line that matches. */
function find(pattern: RegExp, files = Object.keys(SOURCES)) {
  return files.flatMap((file) =>
    SOURCES[file]
      .split('\n')
      .map((line, index) => [file, index + 1, line.trim()] as const)
      .filter(([, , line]) => pattern.test(line)),
  )
}

const filesUsing = (pattern: RegExp) =>
  Object.keys(SOURCES).filter((file) => pattern.test(SOURCES[file]))

describe('security rules in the source code', () => {
  it('reads the source files', () => {
    expect(Object.keys(SOURCES)).toContain('./api/tokens.ts')
  })

  it('uses localStorage only for the colour theme, never for tokens', () => {
    expect(filesUsing(/localStorage/)).toEqual(['./hooks/useTheme.ts'])
    expect(find(/(access|refresh)[_ -]?token|password|e-?mail/i, ['./hooks/useTheme.ts'])).toEqual(
      [],
    )
  })

  it('keeps the refresh token in sessionStorage in one place only', () => {
    expect(filesUsing(/sessionStorage/)).toEqual(['./api/tokens.ts'])
    expect(find(/(local|session)Storage.*(access|password)|(access|password).*Storage/i)).toEqual(
      [],
    )
  })

  it('never writes to the console, so nothing personal ends up in logs', () => {
    expect(find(/\bconsole\.(log|info|debug|warn|error|table|dir)\b/)).toEqual([])
  })

  it('never puts text into the page as HTML', () => {
    expect(
      find(/dangerouslySetInnerHTML|\.innerHTML|\.outerHTML|insertAdjacentHTML|document\.write/),
    ).toEqual([])
    expect(find(/\beval\(|new Function\(/)).toEqual([])
  })

  it('never builds a URL with a token, password or e-mail address', () => {
    // The mock imitates the server, which sends one-time password links.
    const appFiles = Object.keys(SOURCES).filter((file) => !file.startsWith('./mocks/'))
    expect(find(/[?&](access_?token|refresh_?token|token|password|e-?mail)=/i, appFiles)).toEqual(
      [],
    )
  })
})
