# Sign-in tests

These checks were run before the rest of Cordoval AI Browser was built. The aim was only to see whether common sign-in pages load and accept the browser. No accounts were created and no credentials were entered.

## How the tests were run

- Date: 30 December 2026
- Machine: Linux x86_64 (the build environment). These checks were not run on Windows.
- Electron: 45.8.3
- Chromium: 156.0.8078.159
- Window: a plain Electron `BrowserWindow` with sandbox on, context isolation on, Node integration off and web security on
- User agent: nothing was removed. The default Electron user agent was left in place:

```
Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.159 Electron/45.8.3 Safari/537.36
```

- No user agent spoofing and no anti-detection tricks were used
- Each page was opened, given a few seconds to settle, then the final address, title, visible text and a screenshot were recorded
- A second Google check used a truthful user agent that keeps the default string and adds the app name: `... Electron/45.8.3 Safari/537.36 CordovalAIBrowser/1.0.0`

A later step, such as Google or Microsoft deciding that an embedded browser is not allowed after an email address is typed, was not tested. That would have needed a real account.

## Results

### Google

- Requested: `https://accounts.google.com/signin`
- Final address: `https://accounts.google.com/v3/signin/identifier?flowName=WebLiteSignIn&...`
- Title: Sign in - Google Accounts
- What happened: the page loaded and showed the usual Google sign-in card, with an "Email or phone" field, Next, Create account, and the language and legal links. No block message appeared.
- Note: Google chose the `WebLiteSignIn` flow. The same identifier page loaded with the truthful Cordoval user agent.
- Not tested: what Google does after an email address is submitted.

### Microsoft

- Requested: `https://login.microsoftonline.com/`
- The request redirected through `https://www.office.com/login` to the Microsoft Online sign-in page
- Title: Sign in to your account
- What happened: the page loaded and showed "Email, phone, or Skype", Next, Create one, Sign-in options, Continue with Google and Continue with Apple. No block message appeared.
- Not tested: what Microsoft does after an email address is submitted.

### GitHub

- Requested: `https://github.com/login`
- Final address: `https://github.com/login`
- Title: Sign in to GitHub · GitHub
- What happened: the page loaded and showed username or email, password, Sign in, Continue with Google, Continue with Apple and Sign in with a passkey. No block message appeared.
- Not tested: submitting the form.

### Apple

- Requested: `https://appleid.apple.com/sign-in`
- Final address: `https://account.apple.com/sign-in`
- Title: Apple Account: Sign-in and Manage
- What happened: the page loaded and showed the Apple Account card with an "Email or Phone Number" field and Continue. The identifier field sits in the page itself. A first script that only looked at the top document missed it; the screenshot shows the field. No block message appeared.
- Not tested: submitting an Apple Account email or phone number.

### Amazon

- Requested: the Amazon sign-in address
- Final address: `https://www.amazon.com/ax/claim?...`
- Title: Sign in
- What happened: the page loaded and showed "Sign in or create account", a mobile number or email field, and Continue. No block message appeared.
- Not tested: submitting the form.

## What this means for the browser

On this Linux Electron 45.8.3 build, none of the five sites refused to show a sign-in page. That is not a promise that a full sign-in will succeed, especially on Google, which is known to reject some embedded browsers after the identifier step.

Cordoval AI Browser therefore:

- leaves the Chromium user agent intact and adds a truthful `CordovalAIBrowser` token
- does not spoof another browser
- watches for known refusal wording, such as "This browser or app may not be secure"
- if a site refuses, shows a clear message and offers to open the page in the default browser
