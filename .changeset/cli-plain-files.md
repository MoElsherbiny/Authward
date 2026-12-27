---
"@authward/cli": patch
---

`init` and `generate` check a file and use it through one open handle, so a file swapped or created while they run is never read, changed or overwritten.
