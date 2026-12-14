# Codex

aprende runs the Codex CLI you installed, signed in with your own login. It never
asks for, stores or passes on an API key or account credential.

## Sign in

Install Codex, then run `codex login` on the environment's machine. aprende picks
up that login. If a lesson still says your tutor is signed out, select **Refresh**
on that notice. [Provider setup](./install.md#providers) covers installation and
custom configuration.

Earlier versions could connect a ChatGPT account inside aprende. That sign-in is
gone: such an instance now uses your own Codex login, and aprende deleted the
tokens it had stored.

## Use multiple accounts

Each Codex instance uses the login in its own Codex home. With
[developer options](./learning.md#developer-options) on, add another instance in
**Settings → Providers**, then select it from the thread's model picker.

### Continue threads across accounts

A shared Codex home with a shadow home lets work and personal accounts continue
the same threads. The accounts share Codex sessions and configuration while keeping
their own login and available models.

Keep your first account in `~/.codex`. On the environment's machine, sign the
second account into a fresh directory:

```bash
mkdir -p ~/.codex_personal
CODEX_HOME=~/.codex_personal codex login
```

Then add a second Codex instance in **Settings > Providers**:

| Instance       | CODEX_HOME path | Shadow home path    |
| -------------- | --------------- | ------------------- |
| Codex Work     | `~/.codex`      | Leave empty         |
| Codex Personal | `~/.codex`      | `~/.codex_personal` |

Both instances must use the same **CODEX_HOME path**. aprende prepares the shared
state in the shadow directory; do not populate it by copying your whole Codex
home.

The shadow account needs its own `auth.json` file. If Codex uses an OS credential
store, configure file storage for this setup. See
[OpenAI's credential storage guide](https://learn.chatgpt.com/docs/auth#credential-storage).

Use a completely separate **CODEX_HOME path**, with no shadow home, when you want
separate Codex sessions and configuration. That instance cannot continue threads
from the other home.

## Switch accounts in an existing thread

Choose the other account from the thread's model picker. aprende offers compatible
Codex instances that share the thread's **CODEX_HOME path**. Changing accounts does
not move the conversation into a separate Codex home.

If the account is missing from the picker, compare the home paths in provider
settings. If two instances show the same unexpected account or models, check their
reported accounts, refresh provider status, and confirm the second instance has
its own shadow path and login. A shadow-home conflict usually means the directory
contains a copied Codex setup. Use a fresh shadow directory and sign in again.

## Answer questions while Codex works

Codex can ask a question and keep working. Answer it in the thread's question
panel. The answer becomes a new message: it reaches the active turn, or starts
another turn if Codex has finished. Unanswered questions survive reconnects.
If you do not want to answer, dismiss the question from its panel. Dismissing
closes it without sending anything to Codex. This requires a Codex version that
supports async questions.

## Lesson materials

Codex tutors skip project instructions and turn off connected apps, plugins and
your MCP servers. Point the tutor to any local files you want it to read.

Codex has no way to skip your personal instructions, so a tutor still reads
`AGENTS.md` in your Codex home (`~/.codex` by default). Keep coding-only rules
out of it, or give aprende's Codex instance its own Codex home.

## Codex says I hit a usage limit

When Codex stops on a usage limit, the thread names the window that ran out and
when it resets, when Codex reports them. Send the message again after the reset. On a workspace plan the
message also says whether your workspace owner needs to add credits or raise the
spend limit to continue sooner.

## Send feedback to OpenAI

In an existing Codex thread, send `/feedback` with an optional description, for
example `/feedback The agent stopped before finishing the tests`. This uploads
the conversation and Codex logs to OpenAI. The returned thread ID can be shared
with OpenAI support.
