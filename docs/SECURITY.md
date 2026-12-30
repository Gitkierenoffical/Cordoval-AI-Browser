# Security notes

Cordoval AI Browser keeps the OpenRouter key in the main process. After it is saved, the key is never sent to a renderer, written to a log, or placed in a backup.

Approval is decided in the main process at the moment of action, using the real page and control. Page text is treated as untrusted data. A model label can raise risk. It cannot lower it.

While a job is running, a non-GET request from the main frame, a subframe, fetch, XMLHttpRequest or a beacon is paused for approval unless that same destination was just approved. This cannot catch every side effect. It does not see:

- changes that happen entirely in page script without a network request
- actions in a cross-origin frame that the snapshot cannot inspect

When the target is unclear, the browser asks. Executable downloads always ask.

Certificate errors are never accepted silently.
