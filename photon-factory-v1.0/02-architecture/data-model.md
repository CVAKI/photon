# Data Model
See `06-artifacts/memory.sql` for the executable schema.

Entities: `sessions`, `messages`, `tool_calls`, `memories`, `memory_fts`, `memory_vec`, `api_keys` (metadata only; secrets in encrypted file), `key_events`, `usage`, `installed_tools`, `audit_log`, `settings`.

Config shape (`config.json`): see `06-artifacts/providers.schema.json`.
