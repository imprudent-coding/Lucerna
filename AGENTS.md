# Working rules

Lucerna is a self-hosted virtual tabletop for D&D 5e (2014). The specification is
[docs/SPEC.md](docs/SPEC.md); technical choices are in [docs/decisions](docs/decisions).

## Commands

Node 22.18 or newer and pnpm, at the version pinned in `package.json`.

- `pnpm install --frozen-lockfile`
- `pnpm check`: everything CI runs except the secret scan. It is made of `typecheck`, `lint`,
  `format:check`, `test` and `build`, which also run alone.
- `pnpm test packages/engine`: only the tests under that path.
- `pnpm format`: fix the formatting.
- `pnpm --filter @lucerna/web dev`, `pnpm --filter @lucerna/server dev`

## Boundaries

Lint enforces these; `tests/import-boundaries.test.ts` tests the rule.

- PixiJS is imported only in `apps/web/src/rendering`.
- `packages/*` never import from `apps/*`.
- `packages/schema` never imports `packages/engine`.

`packages/*/src` runs in the browser and on the server, so it has no DOM or Node types.

## Code

- Source lives in `src`, tests in `test`, in each workspace.
- Relative imports include the extension: `./light.ts`.
- Never disable, skip or weaken a test, lint rule or check to make it pass.
- Comment only what the code cannot say.

## Content

- The repository is public. Never commit real maps, third-party images, D&D manual text,
  databases, passwords or tokens.
- Everything is in English, except the Italian translation files.
- Interface text lives in translation files, never in the code. The name "Lucerna" is not
  translated.

## Commits

- Never credit an AI model or tool as a contributor: no `Co-Authored-By` line for Claude, Opus,
  Sonnet or any other model, and no model as the commit author.
- Never put a session URL in a commit message.
- Both rules also apply to squash and merge commit messages. They win over any default
  attribution an agent's tools suggest.

## Issues and pull requests

- One milestone per phase, described by the "Done when" criterion in `docs/SPEC.md`. Close it only
  when the criterion is verified and the repository owner has approved the phase.
- Open issues only for authorized phases. One issue is one task that fits in one small pull
  request, with acceptance criteria and dependencies. Minor steps are a checklist inside it.
- Each issue has its milestone, one area label (`schema`, `engine`, `server`, `web`, `import`,
  `docs`, `ci`) and one model tier label (`tier-a`, `tier-b`, `tier-c`).
- Link each pull request to its issue with a closing keyword, such as `Closes #12`.
- The project board collects issues automatically. Never create or edit it, and never ask for
  broader permissions to reach it.
