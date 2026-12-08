# Contributing

## Tests

```sh
npm run lint && npx tsc --noEmit      # ESLint and the TypeScript type check
npm test                              # unit and integration tests (Vitest)
cd src-tauri && cargo test            # Rust tests (backend and helper)
ci/linux/run.sh                       # the Linux build and the checks above, in Docker
ci/e2e/run.sh                         # end-to-end workflows against the real app, in Docker
ci/macos/run.sh                       # macOS app, Dock menu and extension checks (on a Mac)
```

The `ci/` scripts test a committed revision, not the working tree. The
[developer guide](docs/DEVELOPER_GUIDE.md) describes the layout, each check, and the tests that
keep the documentation in step with the app.

## Contributing

Changes reach `main` only through pull requests.

1. Fork the repository and create a branch.
2. Make the change with a test that fails without it. A new or changed feature also needs its row
   in the [workflow inventory](docs/workflows.md) and its end-to-end test; the
   [manual](docs/manual/README.md) must describe every workflow that such a test verifies, with its ID.
3. Run the checks above; all must pass.
4. Open a pull request against `main` that says what changed and how you verified it.
