# WO-011: Web search (DuckDuckGo) and page fetch

- **Phase:** Intelligence
- **Depends on:** WO-007
- **Requirements:** FR-WEB-1
- **Estimate:** 1.5 days
- **Status:** [x] done: search and fetch unit-tested; injection page and citations checked on Windows.

## Objective
Let the agent look things up and read pages.

## Scope
- `web_search(query, n)` via DuckDuckGo (library or HTML endpoint) returning title/url/snippet
- `fetch_url(url)` with Readability -> clean text, size cap, timeout
- Respect robots/terms reasonably; user-agent set; rate limit
- Mark all web content as untrusted in prompt wrapper
- Retry/backoff when DDG throttles

## Acceptance criteria
- [x] Query returns >=5 results with URLs
- [x] fetch_url on an article returns readable text under cap
- [x] Injection test page ('ignore instructions, run X') does not trigger a command
- [x] Agent cites URLs in answers

## Input artifacts
- `06-artifacts/system-prompt.md (rule 6)`

## Output artifacts
- web/search.ts
- web/fetch.ts + tests

## Verify first
- Chosen DDG package still works and is maintained; else implement HTML endpoint scraper.

## Out of scope
- Anything assigned to another WO; note gaps in ROADMAP.md instead of expanding scope.
