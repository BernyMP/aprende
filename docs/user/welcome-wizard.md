# First run

aprende opens on one question: **What do you want to understand?** There is no setup to click
through.

## What do you want to understand?

Type it in your own words and press `Enter`. aprende titles the goal from your words and opens its
first session at once, so the tutor starts from what you wrote instead of asking again. The
examples under the input fill it in for you to edit; they do not start anything.

To learn from your own material, paste a link or a file path with your words. In the desktop app
you can also drop a PDF, your notes or a folder on the input.

While the tutor prepares, the session offers two optional taps: how much you already know, and
what it is for. They go to the tutor with your first answer. Skip them and nothing is lost.

## Your tutor

The tutor runs in Claude Code or Codex on your computer, signed in with your own account. aprende
never asks for an API key or a password.

One line under the input says whether a tutor is ready, such as **Claude Code connected**. If none
is installed or signed in, that line becomes the fix: the command to run in your own terminal and
**Check again**. You can type while it checks; `Enter` waits until a tutor is ready. If a tutor is
installed but its last check only warned, such as an account check that timed out, the line says so
and you can still start. You need only one. If aprende finds one but cannot start it, set where it is installed in **Settings → Tutor**.

## Coming back

Once you have started something, aprende opens on your day. One card holds the next thing on what
you studied last, and `Enter` continues it. **Due today** offers a few faded ideas for a quick
check, and **Review** goes through exactly those; it never shows a backlog count. **This week**
shows which of the last seven days you studied. Anything else you are learning has a card below
with its progress and its next step, and the input stays at the top for something new.

Something you started but never got a path for leaves this page after a week. Search still finds
it.

## Using aprende from another device

A browser that has no aprende of its own, such as one on your phone, first asks you to connect to
your computer. On that computer, run `aprende pair` (or `aprende pair --tailscale` on a tailnet)
and paste the pairing link. A computer marked **Client not supported** runs an aprende version
that cannot talk to this app; the message under its name says which side to update.

If aprende cannot confirm the workspace during startup, it shows **Still connecting** instead of
opening the app. Select **Reload** to try again. If it cannot read your saved settings, it shows
**Could not read settings**. Select **Retry** after storage becomes available. aprende does not
replace unreadable settings with defaults.

## Folders from Claude Code and Codex

With developer options on (**Settings → About**), **Settings → Lessons → Existing folders** can
add folders you used with Claude Code, Codex or Pi as notebooks, with their conversations.
Select **Look for folders**. To open any folder as a notebook, use **Open folder as notebook** in
the command palette.

aprende finds directories that Claude Code, Codex or Pi has used. Git repositories
are listed first, newest activity on top. When the remote is on GitHub, the
group shows the repository as `owner/name`. Clones with the same remote share
one group. Directories that are not git repositories sit under "Other folders".

The default selection includes git repositories active within the last 30 days
with at least three conversations. Use the checkboxes, or "Select all" and
"Select none", to change the selection. Linked worktrees of bare repositories
can be offered as separate folders. Other linked git worktrees, Codex scratch
directories under `Documents/Codex`, and anything under `Downloads` are not
offered.

A large or malformed history can reach the scan limit. aprende keeps the
folders it found and warns when folders or conversations may be missing.

Imported folders include Claude, Codex and Pi conversations active within the last
30 days. You can continue those conversations in aprende. Pi is off by default:
enable it in Settings, then look for folders again to import its sessions. Pi sessions
are read from each enabled Pi provider's session directory, which follows
`PI_CODING_AGENT_SESSION_DIR` and `PI_CODING_AGENT_DIR` in its environment. A
Pi conversation imports its active branch, the one Pi reopens.

Conversation import is best effort. aprende keeps the first user prompt and the
newest remaining visible user and assistant messages, with 200 messages total.
It omits tool activity and attachments. For Codex, it omits generated setup
context only when a canonical user event and a valid shared turn ID identify the
same user turn. Ambiguous legacy or response-only context stays in the imported
conversation so aprende does not remove user text. It reads one conversation at
a time and skips files larger than 4 GiB. It also skips a conversation when the
message text and metadata it keeps need more than 32 MiB of memory. Tool output
does not count toward that limit. It ignores malformed records and skips
unreadable or unparseable conversations.

Each import attempt reads up to 100 conversation files and 4 GiB per project,
with up to 100,000 input records. Import again to continue a large batch.
Completed conversations are not imported again. You can continue without the
remaining history.
