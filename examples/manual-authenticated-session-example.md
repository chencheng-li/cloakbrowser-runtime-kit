# Manual Example: Authenticated Session

This example is intentionally generic and manual.

1. Start the runtime for your configured profile.
2. Wait for the headed browser window to open.
3. Sign in manually in the browser for the site you need.
4. Use `cbr runtime attach <profile-id>` to retrieve the local CDP endpoint.
5. Use `cbr page open <profile-id> <url>` or `cbr capture full-page <profile-id>` after the session is already authenticated.

This repo does not ship public login automation or site-specific business workflows in v1.

