# aprende

aprende is an open-source desktop app for learning difficult things. A tutor finds where the learner's understanding ends, plans a path to their goal as a dependency map, and teaches one reasoning step at a time: predict, explain, check, repair. Learning sessions persist into a knowledge graph that later sessions build on.

aprende is a hard fork of [T3 Code](https://github.com/pingdotgg/t3code) (MIT, by T3 Tools Inc.), and is not affiliated with T3 Tools Inc. It keeps T3 Code's runtime: a Node WebSocket server that runs the learner's own `claude` (Claude Code) or `codex` (Codex CLI) as subprocesses, an event-sourced orchestrator, an Electron shell and a React web client. The tutor talks to the app through aprende's own MCP server. Upstream fixes are ported by hand from the `upstream` remote. Credit T3 Code by name and link only: no T3 logos, icons, branding or endpoints.

## What we never compromise on

1. **The learner's own login.** aprende runs the CLI the learner installed, with their login. It never asks for, stores or proxies API keys or account credentials, and never offers its own claude.ai sign-in.
2. **Local and open.** Learning data stays on the learner's machine. Everything is MIT and built in the open.
3. **Teaching quality over features.** Every tutor-facing change (the tutor prompt, MCP tool descriptions) changes how people learn. Treat model-facing text like code and test it.
4. **Performance.** Learners sit in long sessions. No continuously repainting animations, no oversized WebSocket payloads, lists that render fast.

## How to work here

Prefer simple systems and software that feels obvious. Do not preserve complexity just because it already exists; much of the inherited coding-agent machinery is on its way out. Do not introduce machinery because it looks impressive. Channel both "measure twice, cut once" and "yagni".

Think of these instructions as good defaults. The developer's preferences override anything here. If a rule here fights the task in front of you, say so loudly and get a human sign-off before breaking it.

## Where you work

Each new agent session does its work on a new branch in its own worktree, started from `origin/main`. The main checkout is shared: the maintainer runs their dev app from it, and other sessions leave uncommitted work there. Do not edit, stash, commit or switch branches in it.

If your session opened in the main checkout, make the worktree before your first edit, next to the main checkout and not in `/tmp`: `git worktree add -b <branch> ../aprende-<topic> origin/main`. Then run its setup, which installs and links `.env`: `APRENDE_PROJECT_ROOT=<main checkout> node scripts/setup-worktree.ts`. While `.aprende/setup-running` names a live PID, setup is still installing: wait for it instead of running `vp i`. It ends with `.aprende/setup-done` or `.aprende/setup-failed` (with the error tail); with no marker at all, setup never ran, so run `vp i` yourself. Remove the worktree when the work is merged or dropped.

## A small glossary

- **you** means the agent reading this file and changing aprende.
- **learner** means the person using aprende to learn.
- **tutor** means the model, run through a provider, that teaches inside a session.
- **provider** means the CLI aprende runs for the tutor: Claude Code or Codex.
- **notebook** means a project as the learner sees it: an outline of topics they own, with lesson threads linked to topics. The tutor only proposes outline changes; the learner accepts them.
- **thread** means one learning session: the conversation and its learning record. A **turn** is one learner-to-tutor cycle.
- **learning record** means a thread's questions, answers, assessment and plan, stored by `apps/server/src/learning/LearningService.ts`.

Environment, client, project, aprende home and the orchestration terms: [glossary](docs/internals/glossary.md).

## The two ways to hurt yourself

1. **Killing by pattern.** Never `pkill -f`, `pgrep | kill`, or `kill` a PID you found by matching a name, path, or worktree string: your own agent process has this worktree's path in its argv, and this machine runs several other dev servers at once. Kill only a PID you captured at spawn, or the owner of your port from `ss -H -ltnp` after confirming `/proc/<pid>/cwd` is your worktree. Stop what you started.
2. **Writing to the live install.** `~/.aprende/userdata` is the developer's real aprende database, in use while you work. Never start a server against it, never open it read-write, never clean it up. Copy from it into your worktree's `.aprende` instead (`vp run migrate-dev-db`, or the first `vp run dev`, does this read-only); copy, never symlink. Bring `secrets` and `settings.json` only if the flow under test needs them.

## Hit every surface

The most common defect in this repo is a change that works on the path you tested and is missing everywhere else. Before calling frontend work done, walk this list and say which entries applied:

- **Entry points.** A behavior reachable from the chat view is usually also reachable from Settings, the command palette, and a keybinding. Fixing one is not fixing the feature.
- **Clients.** Web and desktop (wraps web, adds Electron shell/IPC). Shared logic lives in `packages/client-runtime`.
- **Providers.** Claude and Codex each have an adapter. Tutor-shaped features need a decision for both: Claude gets the tutor prompt as its system prompt, Codex as developer instructions.
- **Tutor.** A capability the learner can trigger is usually one the tutor should reach through the `learn` MCP toolkit. That only works when it is a service method, not handler code.
- **Contracts.** Anything crossing the wire is typed in `packages/contracts`. Change the schema and the server, web, and desktop all follow.
- **Reverse states.** If you added a way in, add the way out and the way to see it. Snooze needs unsnooze. Close needs reopen. A one-way door is a bug.
- **Docs.** Check whether the change makes existing guidance inaccurate. Apply the [documentation rules](#documentation) before adding anything.

## Running and verifying

- `vp run dev` starts server and web on this worktree's own state; read the real ports from its `[dev-runner]` lines and the pairing URL from its `pairingUrl:` line. To share over the tailnet, run `vp run dev --share` in the background and give the user the full `pairingUrl:` it prints; do not wire up `tailscale serve` by hand or open that URL yourself. `node apps/server/src/bin.ts pair` mints a fresh one-time link with standard scopes; the startup URL carries admin scopes. Never commit or publish a dev auth token or a startup URL ([Development](docs/operations/development.md) covers reusable dev auth).
- Before you push, run `vp run check:changed`: CI's fast checks for the changed files. While you iterate, run `vp test run <files>` (add `-t "<name>"` for big files). Do not run repo-wide checks (`vp check`, `vp run -r test`, `vp run -r typecheck`) unless asked; CI owns the full suite.
- Run `node -e` snippets from `apps/server` or the owning package. `effect` does not resolve from the repo root.
- Before you write or review a test, read [Testing](docs/internals/testing.md): what to test, how a bug fix proves itself, and how tests wait. Lint enforces the mechanical parts. Backend behavior changes ship with focused tests for that behavior.
- User-visible frontend changes get one integrated pass in a real client with [test-app](.agents/skills/test-app/SKILL.md). The primary agent does this once after integrating; subagents do not launch their own dev servers.
- Real tutor turns cost money. To watch a turn stream through the pipeline and UI, use the free `Replay (dev)` provider that `vp run dev` registers. Replays do not call the `learn` tools, so learning cards need a real provider: use its cheapest model, such as Haiku for Claude.

## Evals

`evals/` checks how real models behave with aprende's model-facing text: agent instructions, MCP tool descriptions and schemas, and generated titles. Before you change that text, read [evals/README.md](evals/README.md) and run the evals it names. When you fix a model behavior bug, add a case that fails before the fix.

## Domain agents

A domain agent lives in `.agents/domains/<name>/`: the paths it owns, a short brief that a hook adds to your context when you edit one of them, and its settled rules. Ask its read-only subagent before you change behavior there. When the developer settles a product decision in that area, add it to the agent's `rules.md` as one line: `YYYY-MM-DD: <rule>. Receipt: <PR or issue URL>`.

## Pull requests

- Never make a PR unless the developer explicitly asks you to do so.
- Merging to `main` deploys: the maintainer's Mac builds and installs every new `main` commit as their desktop app, restarting it if it is open ([Desktop auto-deploy](docs/operations/desktop-autodeploy.md)). Merge only what builds and runs. On that Mac, run `scripts/desktop-autodeploy.sh deploy` right after you merge, then check with `status` that your commit is installed.
- Titles are conventional and plain: `fix(web): new threads no longer spike CPU` (a commit hook and CI check the form).
- Body: the problem in a sentence or two, then how you fixed it. End with the model and harness that did the work.
- UI changes need before/after images, uploaded to GitHub, never committed. Motion or timing needs a short video.
- One request is one PR. Split it only when the maintainer asks.
- When babysitting: call `watch_pull_request` and end your turn. aprende wakes you on checks, comments, or conflicts. Do not poll or sleep. Verify each bot finding against the source, fix real ones, dismiss false positives with a written reason. Stay quiet when nothing is new. Stop when the bots are green on the latest commit.

## Documentation

Most code changes do not need an internal documentation change. Agents can read the code.

- `docs/internals/` is for architectural decisions and their reasons, constraints that span components, and implementation traps that are hard to discover from the source. Before adding a paragraph, ask what a maintainer would get wrong without it. If reading the relevant code answers the question, leave it out.
- Do not document every feature, enumerate fields or methods, narrate control flow, maintain file catalogs, or append PR summaries. Types, tests, and code already record the implementation.
- A local reason the code can't show goes in a short nearby code comment. Use an internal doc when the reasoning crosses boundaries or needs context the code cannot carry well. Link to the relevant source instead of copying it.
- When a documented decision or constraint changes, rewrite or remove the affected text. Do not append another account of the new behavior. A new internal page needs a distinct, durable reason to exist.
- `docs/user/` helps users accomplish tasks, in the shipped product's voice, without implementation details or contributor tooling. Give each major feature a concise section explaining what it does, how to start, and anything unintuitive; update it when how to use the feature changes. A UI tweak does not need a documentation entry, and a new control does not need its own page.
- `docs/operations/` holds maintainer setup, release, and debugging procedures. Keep instructions for operating an installed aprende server in the user guides.
- Do not commit implementation plans, research notes, or agent scratch files; keep them outside the worktree. Track active work in the GitHub issue that owns it, and close or update it when the PR lands.

## How it works

Clients send typed WebSocket requests. The server turns them into _commands_. The _orchestrator_ (`apps/server/src/orchestration-v2/Orchestrator.ts`) serializes commands and decides _events_ without doing any I/O. The _event sink_ commits those events, the _projections_ the UI reads, the _command receipt_, and _outbox_ effects in one transaction. The _effect worker_ then runs the effects, such as starting a provider turn or capturing a checkpoint, and feeds results back as commands. Provider CLIs run as subprocesses; per-provider _adapters_ translate their native protocols into orchestration events.

Learning sits beside the orchestrator, not inside it. The tutor calls the `learn` MCP toolkit (`apps/server/src/mcp/toolkits/learn`), which writes the thread's learning record through `LearningService`. A question's committed answer stays on the server until the learner answers. Answers return through the `learning.answer` RPC, which grades them and sends them to the tutor as the next turn. The tutor prompt lives in `apps/server/src/learning/tutorPrompt.ts`; learners can override it in Settings.

Architecture and its constraints: [overview](docs/internals/overview.md).

## Where code lives

- `apps/server` - WebSocket, orchestration, providers, learning. Effect-heavy: read [Effect services](docs/internals/effect-services.md) before adding server code, and `.repos/effect/LLMS.md` for the Effect library itself.
- `apps/web` - React/Vite UI; learning cards live in `components/learning`. `apps/desktop` wraps it.
- `packages/contracts` - Effect/Schema contracts plus small derived helpers. No heavy runtime logic.
- `packages/shared` - shared runtime utils, subpath exports, no barrel.
- `packages/client-runtime` - client state and RPC shared by the clients.
- `.repos/` - vendored read-only references (lint blocks imports from it). Prefer their patterns over invented ones. Sync with `vpr sync:repos` when bumping the matching dependency. If it is missing (sparse checkout), read a file with `git show origin/main:.repos/<path>`.

## Taste

- Complexity belongs at the adapter boundary. Orchestration stays pure, UI stays dumb.
- Client mutations use `createEnvironmentRpcCommand`. Add protected methods to `CLIENT_GUARDED_RPC_SCOPES` in contracts and use the command's `permissionAtom` for UI availability. Grants are checked at execution against the destination environment; the server remains authoritative. Extend the permission behavior tests when adding a protected method.
- Server features are services; transports stay thin. A `ws.ts` RPC handler, HTTP route, or MCP tool decodes input, calls one service method, and maps errors.
- `apps/web/src/components/ui` exports own their look: pick a `variant` or `size`. Layout classes (width, flex, margin, position) belong on the parent. If none fits and the look is a generic concept, add a variant to the component; a look that belongs to one feature stays in that feature's own component. See [Web UI](docs/internals/web-ui.md).
- Inferred types over annotations. `any` is the enemy.
- Default to no comment. Write one only for a constraint, an external quirk, or an invariant the code can't show. Don't restate names, narrate steps, record history, or explain the fix you just made; the PR carries that.
- React effects are for synchronizing with something outside React. Derive in render and act in handlers instead of syncing state, but don't hide real lifecycle work in refs or stores to dodge one.
- Learners notice a dropped frame, a lying spinner, and a stale label. No continuously repainting animations; they peg the GPU on high-refresh displays.
- Security is important, but should not be over-indexed on, especially for dev mode/maintainer-only features.
