# 0001: Monorepo and tooling

## Context

The browser and the server share the schemas and the vision engine. Every later task builds on
this structure, so the rules between its parts must be checked by machines, not by convention.

## Decision

**Workspaces.** pnpm workspaces, with `apps/web`, `apps/server`, `packages/schema` and
`packages/engine`. Versions used by several workspaces are in the catalog in
`pnpm-workspace.yaml`.

**Shared packages are consumed as source.** Their `exports` point to `src/index.ts`, and they have
no build step.

- Vite and vitest compile them like any other source file.
- The server production build is a Vite SSR build, which bundles the workspace packages and the npm
  dependencies into `dist/main.js`. Only `better-sqlite3`, a native module, stays external. Note 0009
  lists the files that a production image needs.
- In development Node runs the server directly, by stripping the types. This is why Node 22.18 is
  the minimum, why relative imports include the `.ts` extension, and why `erasableSyntaxOnly`
  forbids enums and parameter properties.

**Types.** TypeScript is strict, with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
Each `test` folder has its own `tsconfig.json`, because importing vitest brings in the Node types:
in a single project, `packages/*/src` could use them unnoticed. For the same reason `apps/web` has
one for `vite.config.ts` and one for `src`.

**TypeScript 6.0, not 7.1.** typescript-eslint 8.79 supports versions below 6.1. The version is
held with `~` until that changes.

**Import boundaries are a small local ESLint rule.** The core `no-restricted-imports` ignores
`import()`, which is the likely way to load PixiJS, and does not resolve relative paths.

**Node.** `.nvmrc` has Node 24, used by CI. `@types/node` stays at 22, so that code cannot use an
API missing from the oldest supported version.

**Secret scan.** CI downloads the gitleaks binary and verifies its checksum. The gitleaks action
needs a license for organizations.

## Consequences

- A type error in a shared package also appears in the apps that import it.
- The shared packages cannot be published to npm as they are. Nothing plans to.
- A new workspace must be added to the list in `eslint/import-boundaries.js`.
- To update gitleaks, change its version and its checksum together in `ci.yml`.
