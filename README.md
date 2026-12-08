# PR Reviews for Orca

A sidebar panel for [Orca](https://github.com/stablyai/orca) that shows the GitHub pull requests
you authored, grouped by Linear ticket and drawn as stacks, with buttons that start an agent on a
stack or hand it to an Orca bot for review.

![The My PRs panel with made-up data: tickets APP-150, APP-142 and APP-137, a single PR and two stacks drawn top first down to the trunk](docs/screenshot.png)

<sub>Screenshot of the `demo` scenario in `src/test/demo.ts`: the org, people and tickets are made up.</sub>

> [!WARNING]
> **This plugin is vibe coded.** It was built almost entirely by AI agents, reviewed lightly and
> tested mostly with unit tests and stand-in data. It runs its own Node.js code with your user
> account's access, calls `gh` and the `orca` CLI, and can start coding agents in your
> workspaces. Read the code before you approve it, and expect rough edges.

## What it does

- **My PRs panel.** Every PR you authored on GitHub, fetched with the GitHub CLI.
- **Grouped by Linear ticket.** One section per key in the PR titles (`DEV-1234`), newest
  first, with a "No ticket" section last. A stack joins the ticket most of its PRs name.
- **Stacks like Graphite.** PRs whose base branch is another PR's head form a stack, drawn top
  first down to the trunk (`develop`, `main`) with a status dot per PR: draft, waiting, approved,
  changes requested, merged or closed. A stack that branches off another PR links to it ("on top of
  #180"). Stacks collapse; PRs outside a stack are plain rows.
- **Review state at a glance.** Requested reviewers, approvers, comment threads answered and still
  to answer, line counts and opened date. Titles open the PR on GitHub.
- **Filters.** Account (all, your personal repos, or one org), created range (7 days, a month,
  3 months or custom dates) and Open or All states. Your last choices are remembered.
- **Start Review.** Starts Claude in the stack's Orca workspace with a review prompt, or sends a
  handoff with the PR links to one of your Orca bots.
- **Address review comments.** Starts Claude or Codex in the stack's workspace to work through
  the unresolved threads. Agents are told not to push or reply on GitHub until you confirm.
- **Model choice.** Pick the model per agent (Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.2, or any
  model id).

## Requirements

- Orca **1.4.259** or newer, with plugins turned on (Settings → Plugins).
- The [GitHub CLI](https://cli.github.com), signed in: `gh auth login`.
- To start agents: the repositories added to Orca as projects, and the Claude Code or Codex CLI.
- To send reviews to bots: at least one Orca bot (`orca bot list`).

## Install

From GitHub:

```sh
orca plugin install IgorHalfeld/orca-pr-reviews --json
```

Orca answers `approval_required` with the access the plugin asks for and a fingerprint. If you
accept it, run the command it prints:

```sh
orca plugin install IgorHalfeld/orca-pr-reviews --approve <fingerprint> --json
```

Then open the **My PRs** panel in Orca's right sidebar.

### What you approve

| Access           | Why                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------ |
| `trusted-worker` | Runs `src/worker.ts` in its own Node.js process, which runs `gh` and `orca` with your user account. |
| `storage:own`    | Keeps the last result, your filters and your agent choices.                                      |
| `workspace:read` | Finds the workspace for a stack's repository and branch.                                         |
| `agent:launch`   | Starts Claude or Codex in that workspace.                                                         |
| hook `agent.launch.before` | Adds `--model <id>` to launches this plugin starts. Every other launch passes unchanged. |

## Use

1. Open **My PRs**. It shows the saved result at once and refetches when the result is over 15
   minutes old or the filters changed. **Refresh** fetches now; nothing polls.
2. Pick an account, a range and a state at the top.
3. Expand a ticket and a stack. Click a title to open the PR.
4. On a stack card:
   - **Review with** picks "Agent in workspace" or a bot. For the agent, the next select picks
     the model. **Start Review** starts it.
   - The agent select (Claude or Codex) and its model select drive **Address review comments**,
     shown when the stack has review threads or requested changes.
5. Single PR rows have the same two actions as icon buttons, using your last choices.

The agent starts in a workspace on one of the stack's branches (top first), or else in the
repository's own checkout. If the repository is not an Orca project, the card says so.

## Develop

```sh
git clone git@github.com:IgorHalfeld/orca-pr-reviews.git
cd orca-pr-reviews
orca plugin dev watch . --check --json    # loads the folder into Orca, reloads on save
```

The first load asks for approval the same way an install does. There is no build step: Orca
transpiles the TypeScript and TSX when it loads them.

| Command                              | What it does                                                         |
| ------------------------------------ | -------------------------------------------------------------------- |
| `orca plugin test . --json`          | Runs the tests in Node. `gh` and `orca` are stubbed.                 |
| `orca plugin check . --json`         | Renders the panel for each scenario in `src/panel.check.ts`.          |
| `orca plugin validate . --json`      | Checks the manifest the way Orca loads it.                           |
| `orca plugin shot . --scenario demo --theme dark --width 960 --out docs/screenshot.png --json` | Redraws the README screenshot from made-up data (Orca's window must be minimized). |
| `npx -p typescript tsc -p .`         | Type-checks against the typings Orca writes to `.orca/types/`.       |
| `orca plugin dev request . prs.list --data '{"filters":{"account":"all","range":"30d","from":"","to":"","state":"open"}}'` | Calls the worker as the panel does. |

### Layout

```
orca-plugin.json          manifest: the panel, the worker, the hook, the capabilities
src/
  protocol.ts             panel <-> worker contract: request types, shared types, storage keys
  domain/                 pure logic, no Orca or Node APIs
    pr.ts                 GitHub nodes -> PRs: state, review status, threads, Linear keys
    search.ts             filters -> GitHub search string
    stacks.ts             PRs -> stacks (base -> head chains)
    initiatives.ts        stacks -> initiatives (majority Linear key) -> snapshot
    prompts.ts            agent prompts and bot handoffs for a stack
    models.ts             model queue and the --model rewrite for agent.launch.before
  worker.ts               worker entry: registers requests and the hook
  worker/                 side effects
    exec.ts               spawning gh and orca (swappable in tests)
    github.ts             gh api graphql, user and orgs
    orca-cli.ts           orca bot list, orca orchestration send
    workspaces.ts         picking the Orca workspace for a stack
    launcher.ts           Start Review and Address review comments
  panel.tsx               panel entry: header, filters, initiatives
  panel/
    state.ts              atoms and storage-backed choices
    actions.ts            fetching, filter and model changes, launching
    format.ts, options.ts text, tones and select options
    components/           FilterBar, PrParts, StackActions, Stacks, Initiatives
  test/fixtures.ts        sample PRs for tests and checks
  test/demo.ts            made-up PRs for the README screenshot
```

The panel never runs programs itself: it asks the worker with `plugin.request` (`prs.list`,
`prs.accounts`, `prs.bots`, `prs.launch`), and the worker answers from `gh`, the `orca` CLI and
Orca's host API.

## Known limits

- Stack and ticket titles are guessed from branch names and PR titles; there is no Linear lookup.
- The plugin host API has no method for bots, so bot lists and handoffs go through the `orca` CLI
  (`ORCA_CLI_COMMAND`, then `orca` on `PATH`, then the macOS app bundle).
- `agent.launch` takes no model, so the model is added by the `agent.launch.before` hook. A launch
  command that already names a model keeps it.
- Codex has no model list here: pick "Custom model id…" and type one.
- "All states" over long ranges can return hundreds of PRs. Only the newest tickets open by
  default (about 40 PRs), to stay under Orca's panel render limit.
- In Orca 1.4.292 a `persist: 'storage'` atom keeps only the first value a panel sets, so the panel
  writes its choices to storage itself (`src/panel/state.ts`).

## Contributing

Issues and pull requests are welcome. Before opening a PR, run the test, check, validate and
type-check commands above and make sure they pass.
