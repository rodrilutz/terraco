# Repository Guidelines

## Project Structure

The local server starts in `scripts/local.mjs`. The API lives in `api.mjs`, the browser interface in `public/`, and the SQLite migrations in `drizzle/`. The chat tests live in `scripts/chat.test.mjs`.

## Local Development

Use `Get-ChildItem -Force` from the project root in PowerShell to inspect the workspace, including hidden configuration files. Use Node.js 22.13.0 or later. Run `node scripts/local.mjs` from the root or open `terraco.cmd` on Windows. The local server and tests use built-in modules. To build the deployable Worker, install the development dependencies with `npm ci` and run `npm run build` to generate `dist/`.

## Coding Style and Testing

Follow the existing JavaScript module and naming conventions. If you add a formatter or linter, include its configuration and document the command reviewers can run. Test files use the `*.test.mjs` suffix. Run `npm test` for the full suite or `node --test-name-pattern "offline submission" scripts/chat.test.mjs` for one test.

## Commits and Pull Requests

Use a short, imperative subject describing the change. In a pull request, explain the behavior introduced, give the steps used to verify it, and link the issue when one exists.
