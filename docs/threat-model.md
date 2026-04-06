# Threat Model

Public v1 assumes:

- local runtime only
- loopback-only daemon
- bearer-token protection for mutating routes
- no cross-origin browser control

Accepted:

- local user processes with filesystem access to runtime state can control the daemon

Not accepted:

- arbitrary browser pages issuing cross-origin control requests
- remote network callers
- public credentialed auth automation inside this repo

Unauthenticated `GET /health` is intentionally redacted and must not expose `cdpPort`, `profileId`, or token-bearing metadata.

