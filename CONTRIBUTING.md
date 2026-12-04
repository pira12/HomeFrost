# Contributing to HomeFrost

Thanks for wanting to help! HomeFrost is a small project and every contribution counts: a clear bug report is as valuable as a pull request.

## Ways to contribute

- **Report a bug**: open a [bug report](https://github.com/viperean/HomeFrost/issues/new?template=bug_report.yml). Include your HomeFrost version, how you run it, and the container log.
- **Request a widget**: open a [widget request](https://github.com/viperean/HomeFrost/issues/new?template=widget_request.yml) with a link to the service's API docs.
- **Suggest a feature**: open a [feature request](https://github.com/viperean/HomeFrost/issues/new?template=feature_request.yml). Explain the problem before the solution.
- **Improve the docs**: typos, unclear steps and missing screenshots are all fair game.
- **Write code**: pick an open issue, or add a widget type (see the [development guide](docs/development.md#adding-a-widget-type)).

Found a security issue? Please follow [SECURITY.md](SECURITY.md) instead of opening an issue.

## Development setup

```sh
git clone https://github.com/viperean/HomeFrost.git && cd HomeFrost
npm run demo     # http://localhost:7575, no Docker needed
npm test
```

You need Node.js 22.4 or newer. There is no build step. `npm run demo` and the tests work straight from a checkout; run `npm ci` once to install HomeFrost's one package (the Anthropic SDK), which only the assistant's Claude connection uses. The [development guide](docs/development.md) explains the project layout and architecture.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Keep the change focused: one fix or feature per pull request.
3. Add or update tests. Widget types need a test with a recorded fixture.
4. Run `npm run check` and make sure it passes: it confirms the Anthropic SDK is still the only npm dependency, checks every JavaScript file for syntax errors and runs the tests. GitHub Actions runs the same check, plus a Docker build, on every push and pull request.
5. Update the docs if behaviour or settings change.
6. Use a [Conventional Commits](https://www.conventionalcommits.org) title, e.g. `feat(widgets): add Example widget` or `fix(admin): keep group order after rename`.

For larger changes, open an issue first so we can agree on the approach before you spend time on it.

## Guidelines

- **One npm dependency, and no more.** A short dependency list is a feature: it keeps the image small and the supply chain short. The only package is the official Anthropic SDK (`@anthropic-ai/sdk`, pinned to an exact version), and only `lib/assistant.js` may import it. `npm run check` enforces this: `package.json` may list nothing else, and all other code may only import Node's built-in modules (always with the `node:` prefix) and HomeFrost's own files. Please don't add packages; if you think something needs one, ask in an issue first.
- **Secrets stay on the server.** Anything that is a key, token or password must be a `secret` field and must never reach the browser.
- **Plain language.** Help text and error messages should tell the user what to do next.
- **Accessible UI.** Use real buttons and labels, keep focus visible, and check both light and dark mode.

## Code of Conduct

This project follows the [Code of Conduct](CODE_OF_CONDUCT.md). By participating you agree to uphold it.
