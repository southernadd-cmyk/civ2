# Shared switch-scanning modules

These are the Switch Game Hub's shared scanning modules. Every hub game uses them, so scanning, Space brake, parking, wait-for-speech, input sensitivity and voice behave the same everywhere. They are MIT-licensed (see `LICENSE`) and come from https://github.com/NARBEHOUSE/Narbehouse.github.io/tree/main/bennyshub/shared, as copied into the hub's Merlin game (`southernadd-cmyk/merlin`, `shared/`).

The page loads them only in the switch edition (`?switch=1`), from `src/web/switch.js`.

| File | Git blob | Notes |
| --- | --- | --- |
| platform.js | bcc58f46a1625e7793d399fce6e2fa8b21d8d5f6 | Unmodified |
| scan-status-badge.js | e29ae4c448ac58fbcc42f67a8ab434f23e82f01e | Unmodified |
| choice-scan.js | 4bf8dc9f86b083d1a1123675bbd34dc7644c6940 | Unmodified |
| choice-scan-adapter.js | b736a81d206a3423ff47da9d578a3cfc7cf2c6a3 | Unmodified |
| scan-manager.js | 8b6cc36d19386b40a0442ac2e72fe529301000c7 | Unmodified |
| voice-manager.js | 5b2afea16d8a647917613a8a49af4f3599a597ce | Merlin's copy. Upstream is bc298f7f…; this copy adds the hub's speech bridge (`SwitchHubSpeech`), so speech inside the hub goes through the hub's own voice |

Update them only by copying newer versions from the same source. Keep the blob table current.
