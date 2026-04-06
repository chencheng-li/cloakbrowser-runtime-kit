# Release Gate

Before the first public push:

1. Run tests
2. Run typecheck
3. Run build
4. Run `./scripts/scan-public-release.sh`
5. Verify a fresh clone does not generate sensitive artifacts

The release scan is designed to catch:

- brownfield store identifiers
- site-specific automation strings in public code
- private hostnames or non-loopback raw IPv4 literals
- legacy repo paths and credential-oriented strings
