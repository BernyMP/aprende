# Learning sessions

A session starts with what you want to understand. Type your goal in the composer, such as
"I want to understand how transformers use attention" or "help me get eigenvectors".

## How a session goes

1. **Your goal.** The tutor asks a few questions until the goal is concrete enough to test. In your
   first session it also asks what you are after and how often you plan to study (see
   [About you](#about-you)).
2. **Where you are.** Before teaching, the tutor asks questions that find where your understanding
   ends on each thing the goal depends on. It then shows a summary of what is solid and where to
   start.
3. **Your path.** The tutor lays out the steps from what you already know to the goal, each after
   the ones it depends on. The path changes when teaching shows it was wrong, and it
   highlights the step you are on. A step shows as checked once you pass a check question or
   solve a practice problem on it, and as needing repair when one goes wrong, until a later
   check passes.
4. **One step at a time.** Before each guess you get what you need to think it through: the picture
   and the terms, never the answer. You then guess what comes next, get the explanation, and check
   yourself with a question that applies it. Where you are new to the subject,
   the explanation is a fully worked example, and each next example hands more to you. Where you
   already know the ground, steps start with a problem for you to try.

A session shows one thing to do: the **Current step**, with the tutor's words for it above. Earlier
turns are under **History**. The top bar shows which step of your path you are on, and **Wrap up**
asks the tutor to close the session where you are. **Your path** runs down the right: your goal,
this lesson's steps from new to solid, and your notebook's topics. On a narrow window it folds into
a button. Ask anything in the composer at the bottom; the step waits for you. The mic button there
lets you speak your thinking out loud using your browser's speech recognition.

## Answering

- Pick an option, or write your answer for questions that ask you to recall it in your own words.
- **I don't know** is a useful answer, not a failure.

After you answer, the card shows the correct answer and why.

While a card waits for your answer, opening the session puts you in the card, and the composer
steps back without closing: type there to ask the tutor about the question instead. A number key
pressed in the empty composer still picks that option.

## Practice

Practice problems make you use what you learned, not just recognise it. The tutor offers them after
teaching a step and near the end of a session. To start whenever you like, ask for it, for example
"Let me practice this" or "Give me problems on eigenvectors".

- Work the problem in the card. A problem with several separate answers gives you a field for each.
  One that asks which of a few named things fits each case, or which group each item belongs to,
  is answered by picking: short ones show every item at once with a column per option, and longer
  ones show one item at a time, then a list of your picks to check and change. Number keys pick
  too. aprende grades it the moment you submit, and the card shows which you got right.
- **Hint** shows one hint at a time, gentlest first. The tutor sees how many you used.
- **Give up** sends what you have so far. It tells the tutor where to help. On a problem you answer
  by picking, giving up shows the answers without scoring any picks.
- After the tutor judges your work, the card shows its verdict and a complete solution. Choose
  **Next problem** for another.

Problems you missed come back as a **Retest** in a new form before the practice ends.

When your goal involves programming, problems come with code. The tutor's starter files go in a new
folder under `practice/` in the subject's folder, and **Open** shows them in the files panel, where
you edit them. **Run check** runs the tutor's test command in that folder and shows its output,
stopping it after 30 seconds. It runs on your computer with your permissions, as your own terminal
would, so read the command before you run it. **Submit** runs the check once more and sends your code
to the tutor. The folder stays after the problem ends.

You do not need to install a language to practice in Python, JavaScript, TypeScript or SQL. aprende
brings its own `node`, and the first Python problem downloads Python once (about 40 MB, so it needs
the internet that one time) into `runtimes` in your aprende home. **Run check** uses aprende's
`python3` and `node` even if you have your own. Deleting `runtimes` only makes the next Python
problem download it again. For any other language, such as Go, install it yourself, then quit and
reopen aprende so it finds the new program. The tutor tells you when a problem needs something your
computer does not have. On Windows, aprende brings nothing yet, so every language needs your own
install.

**Terminal** opens a shell in the practice folder for programs that read what you type, running on
your computer with your permissions like **Run check**. Hiding the panel keeps it running with its
recent output; closing its tab ends the shell.

Some problems are answered with a drawing, such as a diagram, a graph or a sketch of a process.
**Open canvas** opens a drawing canvas beside the lesson, with the tutor's starting picture on it.
Draw with the shapes, arrows, text and pen in its toolbar; on a trackpad, two fingers move around
the page and a pinch zooms. Parts of the starting picture that the tutor fixed in place snap back if
you move or delete them, but you can still draw arrows to them; a fixed arrow follows a box you are
free to move. Your drawing saves itself as you
draw, in `sketch.excalidraw` in a new folder under `practice/`, and is there when you come back.
**Submit** sends the tutor a picture of what you drew; the canvas does not need to be open.
Once you hand it in, the card shows that picture and the canvas stays open for you to look at, but
no longer changes.

A question you answer in your own words has **Sketch** beside **Answer**: it opens a blank canvas,
saved in `practice/sketches/`, and a picture of it goes to the tutor with your answer, or as your
whole answer. Erase everything on it to answer without it.

Three other practice cards shape themselves to what you are practicing:

- **Compiled sequences** run 2 to 8 quick beats locally with zero waiting between beats (choices,
  ordering steps, spotting a flaw, faded blanks, and quick predictions). Pick with `1`–`6` or
  `A`–`F`, press `Enter` to advance, or pause on any beat to ask the tutor; two misses in a row
  offer an immediate repair pause.
- **Quick review** lets you recall ideas without starting a tutor session. Press Space or Enter
  to reveal an answer, then 1–4 to rate your recall. Choose **Repair with tutor** to work on
  anything you missed.

- **Interactive labs** put a live simulation inside the card (such as sliders, draggable points or
  steppable traces). As you manipulate it, the card shows your current state and any built-in checks;
  **Submit** sends that configuration to the tutor, and **Reset** restores the starting state.
- **Faded worked examples** show early reasoning steps with why each move works, then leave later
  steps blank for you to complete. After the tutor concludes, the card reveals the expected step
  alongside yours.
- **Spot-the-flaw critiques** show a numbered argument, derivation or code snippet with a subtle
  error. Click the flawed step (or steps) and explain why it fails; submitting checks whether you
  pinpointed the flaw and sends your diagnosis to the tutor.

## Files

Mention files with `@` or by path, such as a PDF of lecture notes or a photo of a worked problem.
The tutor reads them but never changes them.

## What aprende remembers

The tutor records the key ideas each session taught, and how they follow from each other, in a
knowledge graph on your computer. New sessions check it first, so the tutor skips what you already
learned. For a copy of your goals, session titles, ideas and review schedules, go to
**Settings → Your data** and choose **Export JSON**. Conversations and files stay on the
machine where you studied. You can also open an existing folder of study materials here.

## Goals and sessions

Press `mod+k` to find a goal, session, message or idea. Pick **New** to start from the home page,
or choose **Today** to return there. [History](./thread-sidebar.md) groups your sessions by goal
and lets you restore archived sessions.

Open a goal and choose a topic to pick up where you left off. You can add, rename, reorder or
remove topics without losing past sessions. A finished topic can have **Takeaways** that bring
together its main ideas and the mistakes you worked through.

## Ideas

Search for an idea by name or by a phrase you remember. Open the result to see its explanation,
the ideas it builds on and the sessions where you learned it. Press `mod+alt+k` to browse ideas. Select a goal to see only the ideas taught there.

## Review

Choose **Review** in Search or press `mod+alt+r` to see ideas due for review.
Choose a goal to review its ideas. Choose **Quick review** to work through a short set or
**Review with tutor** to start a session in that goal.
A correct answer can also refresh related ideas. Ideas you recall on your own come back later.
A missed idea comes back sooner.

## About you

With [developer options](#developer-options) on, **Settings → Tutor → About you** lets you
adjust preferences including language, examples and how often you study.

## Choosing your tutor

In **Settings → Tutor**, leave **Automatic** selected to use an available tutor, or choose
Claude Code or Codex for new sessions. Each uses your own login. Check the sign-in status here.
If aprende cannot find an installed app, enter the full path to its executable.

## The tutor prompt

With [developer options](#developer-options) on, **Settings → Tutor → Tutor prompt** shows the instructions the tutor follows. You can edit them and
restore the default at any time. Your choices under **About you** are added after whichever prompt
is in use, so you keep them, and later improvements to the default, without editing it. Changes
apply to sessions you start or resume after saving.

## Developer options

Turn on **Settings → About → Developer options** to manage provider instances, models, project
defaults, screen capture on desktop, or the tutor prompt. This also reveals idea editing, merging
and review snoozing. Under Ideas, choose **Deleted** to restore a deleted idea with its review
schedule. Choose **Unmerge** on a combined idea to separate it again.
