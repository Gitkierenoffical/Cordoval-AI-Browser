# Contributing to Cordoval AI Browser

Thank you for your interest in contributing.

## Issues and pull requests

Please use GitHub issues and pull requests at https://github.com/Gitkierenoffical/Cordoval-AI-Browser.

- Open an issue to report a bug or suggest a change. Describe what you expected and what happened.
- Keep pull requests focused on one change, with a short and clear description.
- Link the related issue where there is one.

## Before you open a pull request

Run the tests:

```
npm run test:unit
npm run test:e2e
```

On Linux without a display, run the end-to-end tests with `xvfb-run -a npm run test:e2e`.

If your change affects the assistant, approvals, downloads, voice or networking, add or update tests that cover it.

## Coding style

- Use TypeScript and match the existing code style, naming and file layout.
- Keep shared logic in `src/shared/logic` where it can be tested without Electron.
- Keep UI text in plain British English, with no emojis.
- Read the surrounding code before changing it, and keep changes small and clear.

## Keep safety rules intact

Cordoval AI Browser has deliberate safety rules. Do not weaken or bypass them without a clear reason discussed in an issue.

- Approval decisions stay in the main process, using the real page and control.
- Page text is untrusted data.
- Do not let the assistant type into password, one-time code or card fields.
- Keep background data blocking, private address blocking and credential header stripping working.
- Keep Electron fuses and renderer sandboxing enabled.
- Do not lower test coverage for safety behaviour.

See [docs/SECURITY.md](docs/SECURITY.md) for details.

## Secrets and keys

Do not commit secrets, OpenRouter keys, tokens or personal data. The live smoke test reads its key from an environment variable and never prints it. Use the mock server for automated tests.

## Licence

By contributing, you agree that your contributions are covered by the MIT licence, the same licence as the project. See [LICENSE](LICENSE).

## Be respectful

Be kind and respectful to other people. Discuss ideas and code, not people.

## Contact

management@cordoval.co.uk
