# Security notes

Cordoval AI Browser keeps the OpenRouter key in the main process. After it is saved, the key is never sent to a renderer, written to a log, or placed in a backup.

Approval is decided in the main process at the moment of action, using the real page and control. Page text is treated as untrusted data. A model label can raise risk. It cannot lower it.

A control keeps the same id from the moment the page is read until the action. Checking whether the page changed does not renumber controls. The page check covers the address, title, visible text, and form values, including hidden fields.

Clearly harmless controls do not ask: expand, next page, tabs, close, plain links, opening a tab, and running a search. Typing into an ordinary field, and clicking a field to fill it, do not ask. Sending, buying, deleting, submitting and signing in ask once, at that action. A control with no readable name, or a name the browser does not recognise, still asks. If you refuse an action, the assistant is told. If it tries that same action again, the job stops.

The browser closes the background data gap after an assistant action:

- A GET or HEAD request is allowed, unless it resolves to a private address the user did not open while a job is running.
- A CSP report is allowed.
- A request outside an assistant action window is allowed, for example background traffic on initial page load before the assistant has acted.
- Every assistant click, typing action and Enter press starts a fresh five second action window. During that window, any other non-GET, non-HEAD request is held and needs approval. This includes page fetch and XHR POST, PUT, PATCH and DELETE requests, navigator.sendBeacon traffic, and unapproved form navigations.
- Background analytics and beacons are not bypassed during an action window. They are held and grouped like any other background request.
- A request already approved for that action, such as the matching form submission after the user allowed it, is allowed once without another prompt.
- Held requests for one action are grouped into one approval prompt. The detail lists each method, resource type such as beacon, fetch, XHR or form, and address or host. The prompt defaults to Block, which is focused, so Enter or Escape blocks and clicking Allow once allows every held request in the group.
- If the user blocks the group, later background requests in that same action are blocked at once without another prompt. If the user stops the job or closes the tab while a group is held, every held request is cancelled.

This can still miss a few things:

- A page can wait until the short action window after an assistant action has passed, then send data.
- A request can change DNS between the check and the connection. The browser checks the name and the addresses it resolves to, but it cannot pin the later connection.
- Closed shadow roots are not visible to the page snapshot.
- A cross-origin frame cannot be inspected. The assistant is told that the frame could not be read.
- Changes that happen entirely in page script, with no network request, are not held.

When the target is unclear, the browser asks. Executable downloads always ask. A download that needs approval is cancelled before any save dialog. If you allow it, the browser starts that download again and saves it once.

The assistant does not read file pages.

A DNS lookup that fails during a job is treated as blocked. Certificate errors are never accepted silently.
