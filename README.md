# PR Reviews

The **My PRs** sidebar panel lists the PRs you authored on GitHub, grouped into one initiative per
Linear key (DEV-1234) found in their titles, newest first, with a "No ticket" group last. PRs
that chain base -> head in a repository form a stack, drawn top first with the trunk at the
bottom; a whole stack joins the initiative of its majority key, and a stack that branches off
another PR says "on top of #N". Filters at the top pick the account (all, your personal repos or
one org), the creation range (7 days, a month, 3 months or custom dates) and Open or All states.

- `src/worker.ts` runs `gh api graphql` (and `gh api user/orgs`, `orca bot list`) through
  `child_process`, keeps the snapshot, filters and choices in `orca.storage`, and starts agents
  with `agent.launch` or hands a stack to an Orca bot with `orca orchestration send`.
- `src/model.ts` is the pure grouping logic; `src/protocol.ts` types the panel <-> worker requests.
- `src/panel.tsx` is the components panel.

`orca plugin test .` runs the tests (gh and orca are stubbed), `orca plugin check .` renders each
scenario in `src/panel.check.ts`, and `npx -p typescript tsc -p .` type-checks.

## Develop

```sh
orca plugin validate .
orca plugin dev watch .    # loads this folder into Orca and prints its logs and reloads; Ctrl-C unloads it
```

Orca names the publisher after where the plugin is installed from: the GitHub or GitLab owner of
its repository, or `local` for a folder. See
https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md.
