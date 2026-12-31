# Security notes

Cordoval AI Browser keeps the OpenRouter key in the main process. After it is saved, the key is never sent to a renderer, written to a log, or placed in a backup.

Approval is decided in the main process at the moment of action, using the real page and control. Page text is treated as untrusted data. A model label can raise risk. It cannot lower it.

A control keeps the same id from the moment the page is read until the action. Checking whether the page changed does not renumber controls. The page check covers the address, title, visible text, and form values, including hidden fields.

Clearly harmless controls do not ask: expand, next page, tabs, close, plain links, opening a tab, and running a search. Typing into an ordinary field, and clicking a field to fill it, do not ask. Sending, buying, deleting, submitting and signing in ask once, at that action. A control with no readable name, or a name the browser does not recognise, still asks. If you refuse an action, the assistant is told. If it tries that same action again, the job stops.

While a job is running, the browser tells page traffic apart like this:

- A GET or HEAD request is allowed, unless it resolves to a private address the user did not open.
- A CSP report, or a request to a known analytics or telemetry address, is treated as traffic the page sends by itself and is allowed.
- A page beacon, or a fetch or XHR the page sends by itself, is allowed. That includes background analytics after the assistant has typed or used a harmless control.
- A non-GET navigation that follows a recent assistant click, typing or Enter is held, because it may be a form submission. If that action was approved, the one matching request is allowed once.
- A fetch or XHR is held only after the assistant clicks a link, or a control that needed approval. If that action was approved, the one matching request is allowed once. The match is the method and the full destination, including the query, when the form names them. When a scripted button does not name a destination, the next request with that method is allowed once. Any other held request in that short window asks.

This can miss a few things:

- A page can send data to an address that looks like analytics.
- A page can wait until the short window after an assistant action has passed, then send data.
- A request can change DNS between the check and the connection. The browser checks the name and the addresses it resolves to, but it cannot pin the later connection.
- Closed shadow roots are not visible to the page snapshot.
- A cross-origin frame cannot be inspected. The assistant is told that the frame could not be read.
- Changes that happen entirely in page script, with no network request, are not held.

When the target is unclear, the browser asks. Executable downloads always ask. A download that needs approval is cancelled before any save dialog. If you allow it, the browser starts that download again and saves it once.

The assistant does not read file pages.

A DNS lookup that fails during a job is treated as blocked. Certificate errors are never accepted silently.
