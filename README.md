# CloakBrowser Runtime Kit

macOS-first anti-association runtime infrastructure for isolated browser profiles.

This repo ships a narrow runtime kernel for launching, attaching to, capturing, and health-checking isolated CloakBrowser profiles. It is designed for self-deployable runtime operations, not as a public marketplace automation tool.

## What This Repo Is

- A generic runtime for isolated browser profiles
- A small CLI for lifecycle, attach, open, capture, and health flows
- A macOS-first launcher/app-builder layer
- A clean-room public extraction with sanitized examples only

## What This Repo Is Not

- Not a public site-automation product repo
- No public login automation in v1
- No marketplace-specific business workflows in v1
- No public credentialed auth automation overlays

## Core Concepts

- `Profile`: stable public identity with browser, proxy, and optional tunnel settings
- `RuntimeInstance`: launch-generated state for one active runtime process
- `controlPort`: loopback daemon port
- `cdpPort`: loopback Chromium DevTools port
- `state files`: runtime metadata stored under user state paths

## Quick Start

1. Install dependencies:

```bash
bun install
```

2. Copy the example profile config:

```bash
mkdir -p ~/.config/cloakbrowser-runtime
cp examples/profiles.example.json ~/.config/cloakbrowser-runtime/profiles.json
```

3. Start a runtime:

```bash
bun run src/cli.ts runtime start demo-us
```

4. Attach to the running instance:

```bash
bun run src/cli.ts runtime attach demo-us
```

5. Open a page:

```bash
bun run src/cli.ts page open demo-us https://example.com
```

6. Capture a full-page screenshot:

```bash
bun run src/cli.ts capture full-page demo-us
```

7. Check daemon health:

```bash
bun run src/cli.ts daemon health demo-us
```

## CLI Overview

- `cbr profile list`
- `cbr runtime start <profile-id>`
- `cbr runtime stop <profile-id|runtime-instance-id>`
- `cbr runtime status [profile-id]`
- `cbr runtime attach <profile-id>`
- `cbr page open <profile-id> <url>`
- `cbr capture full-page <profile-id> [--page-url URL]`
- `cbr daemon health <profile-id>`
- `cbr macos build-app <profile-id> <output-app-path>`

## Manual Example Workflow

This repo may be used with manually signed-in browser sessions. Keep the browser interaction human-driven: sign in manually in the headed browser first, then use the generic runtime to attach, navigate, and capture. See [examples/manual-authenticated-session-example.md](./examples/manual-authenticated-session-example.md).

## Security And Trust Boundary

- The daemon binds to loopback only.
- Mutating endpoints are bearer-token protected.
- Unauthenticated health output is redacted.
- Cross-origin browser control is disabled by default.

See [docs/threat-model.md](./docs/threat-model.md) and [docs/release-gate.md](./docs/release-gate.md).

## Platform Support

v1 is intentionally macOS-first.

## Release Notes

Use the clean-room release gate before the first public push:

```bash
./scripts/scan-public-release.sh
```

## Contributing

- Keep public docs and examples sanitized.
- Keep private overlays out of the public contract.
- Do not reintroduce marketplace-specific business verbs into the public CLI.
