# Repository Guidelines

## Project Structure

At the time of writing, this workspace contains only `AGENTS.md`. The source layout, test locations, and asset directories are still open. When adding the first application code, update this section with its entry point and the paths a contributor needs to find the implementation and its tests.

## Local Development

Use `Get-ChildItem -Force` from the project root in PowerShell to inspect the workspace, including hidden configuration files. Build, run, and test commands have yet to be established. When introducing a runtime, record its required version, the dependency installation command, and the command that starts the application. Verify those steps from the project root before documenting them here.

## Coding Style and Testing

Use the first implementation to establish naming and indentation conventions for its language. If you add a formatter or linter, include its configuration and document the command reviewers can run. When adding a test suite, record the test file naming pattern and how to run one test as well as the full suite.

## Commits and Pull Requests

This workspace has no Git history from which to infer a commit convention. Use a short, imperative subject describing the change. In a pull request, explain the behavior introduced, give the steps used to verify it, and link the issue when one exists.
