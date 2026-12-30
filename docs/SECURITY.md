# Security notes

Cordoval AI Browser keeps the OpenRouter key in the main process. After it is saved, the key is never sent to a renderer, written to a log, or placed in a backup.

Approval is decided in the main process at the moment of action, using the real page and control. Page text is treated as untrusted data. A model label can raise risk. It cannot lower it.

While a job is running, a non-GET main-frame request is paused for approval. This cannot catch every side effect. It does not see:

- requests made only inside the page with `fetch` or `XMLHttpRequest`
- changes that happen entirely in page script without a navigation
- downloads that start without a main-frame request
- actions in a cross-origin frame that the snapshot cannot inspect

When the target is unclear, the browser asks.

Certificate errors are never accepted silently.
