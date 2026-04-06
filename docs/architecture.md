# Architecture

`cbr` is a small runtime kernel with five main pieces:

- `src/config.ts`: public profile schema, state paths, runtime-instance naming
- `src/tunnel.ts`: ssh-key tunnel lifecycle helpers
- `src/browser-manager.ts`: headed CloakBrowser lifecycle
- `src/server.ts`: loopback daemon with redacted health and token-protected mutating routes
- `src/cli.ts`: public CLI surface

Runtime flow:

1. Load a `Profile`
2. Start the optional tunnel
3. Launch CloakBrowser with a persistent profile and discovered CDP port
4. Start the loopback daemon on a discovered control port
5. Write `RuntimeInstance` state and current pointer files
6. Use CLI commands to attach, open, capture, check health, or stop the runtime

