# Configuration

Default config path:

```text
~/.config/cloakbrowser-runtime/profiles.json
```

Override with:

```bash
export CBR_PROFILES_CONFIG=/path/to/profiles.json
```

Core schema:

- `version`: currently `1`
- `defaults.stateRoot`
- `defaults.logRoot`
- `defaults.extensionsRoot`
- `defaults.downloadsRoot`
- `profiles.<profileId>.browser.profileDir`
- `profiles.<profileId>.browser.fingerprintSeed`
- `profiles.<profileId>.browser.timezone`
- `profiles.<profileId>.browser.locale`
- `profiles.<profileId>.network.proxy`
- `profiles.<profileId>.network.tunnel`
- `profiles.<profileId>.macos.bundleId`

`profileId` must match:

```text
^[a-z0-9][a-z0-9-]{1,31}$
```
