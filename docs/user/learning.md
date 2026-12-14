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
- **Quick sprint** refreshes due FIRe frontier ideas locally at 0ms without starting a tutor turn
  (`Space`/`Enter` to reveal, `1`–`4` to grade, automatic FIRe boosts to underlying premises, and
  one-click **Repair with tutor** for any missed idea). Start one from **Keep sharp** on Home or
  from the review bar in **Knowledge**.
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
learned. In a notebook, the tutor looks at what you learned in that notebook and in quick questions,
and asking it what to review lists that notebook's ideas; ask it to look across all your notebooks
when you want everything. Moving a session to another notebook takes what it taught along.

## Notebooks

Each notebook holds one subject, like a notebook per class. Its outline lists the
topics you are working through, in order, and each lesson is a session on one topic.

aprende opens on **Notebooks**. The notebook you studied last comes first, under **Pick up where
you left off**, and the rest follow, each with how much of it you have learned and the topic to
study next. The button on each card takes you to its next step. Come back with the aprende mark
at the top left of any page or `mod+alt+l` (customize `notebooks.open` in
[**Settings → Keybindings**](#developer-options)). **Search**, **Knowledge**, **Usage** and
**Settings** are at the top of this page.

aprende keeps track of your lessons for you: you pick a notebook and a topic, and it opens the
right lesson. There is no list of lessons to manage. To see and arrange every lesson yourself,
turn on [developer options](#developer-options), then **Settings → General → Sidebar → Lesson
list** (see [Working with threads](./thread-sidebar.md)).

**Ask a quick question** starts a session outside any notebook. Its empty page lists five
questions to try, each a different way to use the tutor: finding where your understanding breaks,
planning a path to a goal, studying from your own notes, being quizzed, and reviewing. Picking one
puts a fuller request in the message box for you to edit and send. The questions you are still
using are listed under **Quick questions** on the Notebooks page. A question leaves the list a day
after you last used it, or when you choose **Done**; search still finds it, and sending it a
message brings it back. A question you bring back yourself, with undo or **Show on the home page**
in its menu, stays until you use it again. A question also stays listed while the tutor waits
for your answer.

**New notebook** opens a session right away. You don't need to know yet what you want to study:
the tutor asks, one question at a time, what you want to learn, why, and what you are working
toward, such as an exam. A notebook started from setup's **What do you want to learn?** begins
with your answer, so the tutor asks only what is still missing. Then it names the notebook, finds your starting point and suggests an
outline. Accept the outline and your notebook opens, ready for a lesson on its first topic. You can
rename the notebook in its settings. To bring in a session from outside any notebook, use
**Move to notebook** in its menu.

Open one notebook by clicking its name, the notebook name above a session, **Open notebook** in the
command palette, or `mod+alt+o` (customize `notebook.open`).

- Click a topic to study it: a topic you have not started begins a lesson, one you are learning
  returns to its lesson, and a learned one reopens its lesson. **Start** or **Continue** at the
  top picks the next topic: the one you are learning, or else the first one not started. To begin
  a topic again, choose **Start a new lesson** in its **…** menu.
- The outline is yours. Add, rename, reorder or remove topics as you go. Removing a topic keeps its
  lessons.
- **All lessons**, below the outline, lists every lesson in the notebook. To file a lesson under
  another topic, or under none, use the topic button next to it there.
- **I already know this** marks a topic known. The tutor still checks it when a lesson builds on
  it, so marking it does not skip what you need.
- Under the topic, a word says how its ideas stand for review: **Review due**, **Fading**, **Not
  reviewed yet** or **Fresh**. The bar at the top counts the topics with a review due.
- **Set a goal or exam date** gives the notebook its own goal; tell the tutor your exam date and it
  saves it here too. A goal set here replaces the one in your profile for this notebook. From three
  weeks before the exam through exam day, reviews of this notebook's ideas come sooner, to keep
  them sharp for it. After the exam, review returns to its usual pace, and the bar offers to clear
  or update the date.
- At the start of each lesson the tutor reads a short summary of what earlier lessons in the
  notebook recorded, such as ideas that are fading, so it can warm them up first. It still checks
  what you know before teaching.
- The tutor marks a topic learned once every step on the lesson's path is checked, or, in a
  lesson without a path, once you solve a practice problem. A notebook's first session ends
  with a suggested outline, and later lessons may suggest changes, such as a missing topic. A
  suggestion shows as a card in the lesson and on the notebook; nothing changes until you choose
  **Accept**.
- When a lesson's topic is learned, the tutor publishes a **Field Guide** capturing the core
  mental-model invariants, traps you repaired, and any interactive lab from the lesson. It appears
  at the end of the lesson and stays pinned on the topic in your notebook outline so you can reload
  the idea in seconds or launch a 60-second refresh.

Sessions started outside a notebook have no outline.

## Knowledge

**Knowledge** shows everything your sessions have recorded, in either **List** or **Atlas** view.
Open it from the Notebooks page or the command palette, or press `mod+alt+k` (customize
`knowledge.open` in [**Settings → Keybindings**](#developer-options)). Each idea shows what it
follows from and the sessions that taught it; open a session to reread how it was taught. Search, or
pick a subject, to narrow the view.

In **Atlas** view, your ideas appear as a pan-and-zoomable dependency map colored by memory health.
Click any idea to illuminate the foundations it builds on and the ideas that depend on it, inspect
its review state, or start practice on that idea alone or together with its foundations.

To practice, select the ideas you want and choose **Practice**. aprende starts a session in the
subject that taught them most recently, or another subject you pick, and the tutor starts posing
problems on exactly those ideas.

### Fixing your ideas

Open an idea's **…** menu to **Edit** its name and wording or **Delete** it. Sessions often record
the same idea twice: select both and choose **Merge**, then pick the one to keep. The others become
part of it, with their sessions and reviews, and it shows what it **Includes**; **Unmerge** splits
one back out. A merge never pushes back a review: the kept idea comes due no later than the
earliest of those you have reviewed, and a copy you never reviewed changes nothing.

**Undo** in the message that follows an edit, delete or merge reverses it. Deleted ideas leave the tutor's
view and your reviews, and wait under **Deleted**, where **Restore** brings one back with its
review schedule.

## Review

Ideas you learned come back for review, spaced further apart each time you recall them. Bringing
an idea back from memory just as it starts to fade is what makes it last.

Each idea shows when its next review is. **Due for review** lists the ones due now; open it from
**Knowledge**, from the command palette (**Review what's due**), or press `mod+alt+r` (customize
`knowledge.review` in [**Settings → Keybindings**](#developer-options)). **Review** starts a
session on the ideas you are most likely to forget, up to 10, where the tutor asks you to recall
them.

**Keep sharp**, at the top of the Notebooks page, compresses due ideas down to the smallest set of
**frontier checks** whose derivation chains cover the rest. Solving a frontier check cleanly
implicitly refreshes its underlying foundations via FIRe, so you stay sharp in a few minutes
instead of grinding through dozens of individual flashcards.

How a problem goes sets the next review. Recalling an idea without hints, in your own words or
work, spaces it further out, the more so the longer you held on to it; this counts even before it
is due, once 12 hours have passed since you last practiced it. Solving a higher-level idea cleanly
also gives fractional implicit credit down its derivation chain, gently strengthening the
foundations it builds on so you are not asked to re-drill basics you just used. Needing hints, a
partial answer, or picking the answers in a matching problem keeps the same gap when the idea is
due. A miss brings it back sooner, once in any 12 hours. How often you study sets the first gap and
how much of an idea you should still remember when it comes back (see [About you](#about-you)).

**Snooze a week** puts off a due idea; **Unsnooze** brings it back.

## About you

**Settings → Tutor → About you** holds a few choices the tutor follows:

- **What you're after:** deep understanding, preparing for an exam, a skill to use, or the gist.
- **How often you study:** sets how soon ideas come back for review.
- **Teach in** and **Examples from:** the language to teach in, and things you care about for
  examples.
- **Diagrams** and **Explanations:** how often you want a diagram, and how long explanations run.

While either of the first two is not set, the tutor asks for it on a card and saves your answer. It may suggest
a change later; nothing changes unless you choose it. These change how the tutor teaches, never
whether you do the work: it still asks you to predict and check, and it gives hints, not answers,
on problems you are working.

## Choosing your tutor

**Settings → Tutor → New lessons → Model** chooses the tutor for new lessons: Claude or Codex, the
model, and how hard it thinks. A lesson keeps the tutor it started with. **Tutor app** shows whether
each one starts on your computer; if aprende cannot find it, enter where it is installed under
**Binary path**. When the tutor cannot start, the lesson says so in one line with a link to these
settings, and **Details** shows the full message.

## The tutor prompt

**Settings → Tutor → Tutor prompt** shows the instructions the tutor follows. You can edit them and
restore the default at any time. Your choices under **About you** are added after whichever prompt
is in use, so you keep them, and later improvements to the default, without editing it. Changes
apply to sessions you start or resume after saving.

## Developer options

aprende hides what a learner does not need. **Settings → About → Developer options** shows it:
the other settings pages (General, Keybindings, Providers, Lessons, Notebooks, Archive and
Diagnostics), the model picker in the message box, the record of what the tutor did before each
reply, the timeline's message map, and file and lesson commands in the command palette, such as
**Go to file**, **Search notebook files**, **Copy lesson** and **Restart tutor session**. Turn it off
to hide them again.
