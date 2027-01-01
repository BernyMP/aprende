# Learning sessions

Type what you want to do, such as “Read a bus timetable in 24-hour time” or “Find the bug in a
recursive function”. A short goal is enough to start.

## How a session goes

1. **Learn** one rule or contrast. For a visual idea you might get a diagram instead.
2. **Practice** with three to five quick questions. Try the same move in a few different
   situations. Each answer and its explanation appear immediately, even while the tutor is busy.
3. **Review** what you tried. A clean run on the first try verifies the step. You can also verify
   it by solving a linked practice problem without a hint. Use **Review questions** to revisit
   each answer, **Try another** for a fresh example or **Back home** to stop.

If you miss a question, the tutor can ask one quick question about the difference that mattered,
then give you another try. Choose **I don't know yet** to skip a question. A skip or a hint gives
you a chance to practice the step again.

**Current step** keeps the task and its explanation together. **History** shows earlier turns
and full replies. Open **Your path** to see your goal, topics and current step. **Wrap up** shows
where you stopped, and **Keep going** brings you back. You can type a question in the composer
at any time. If you only want an explanation, say so.

## Answering

Tap an option to answer or fill a blank. You can also use `1`–`6` or `A`–`F`. **Next question** or `Enter`
moves on after the explanation. **Finish** sends the results of the whole set to the tutor.
You can pause to ask for help. After two misses in a row, you’ll see a shortcut to do that.

To put steps in order, tap them from first to last. Tap a selected step again to undo it. The
last tap checks your order. Other tasks ask you to match categories or spot a mistake. For a
single mistake, tap the flawed step. For several, select the steps and submit them together.
You can practice writing or proofs by asking for a written task.

## Practice

Ask for a topic or choose an idea to practice. In a worked example, tap the missing pieces to
finish the reasoning. In a lab, adjust a slider or move an object to see what changes. **Reset lab**
restores the starting state. **Submit** sends your settings and the checks to the tutor.

On a practice problem, **Get a hint** gives one clue at a time. **Show me how** ends the attempt
and lets the tutor see where you got stuck. You can try the same idea in a different situation.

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

For a written question, **Sketch** opens a blank canvas. Your sketch is saved in
`practice/sketches/` and goes to the tutor with your answer. Erase it to send only your words.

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
and lets you restore archived sessions and goals.

To rename a goal or take it off Today, open it and use the menu beside its title: **Rename goal**
or **Archive goal**. Archiving keeps its sessions, path and files; **Restore** brings it back from
the goal's page or from **History → Archived**.

Open a goal and choose a topic to pick up where you left off. You can add, rename, reorder or
remove topics without losing past sessions. A finished topic can have **Takeaways** that bring
together its main ideas and the mistakes you worked through.

## Ideas

**Ask a quick question** starts a session outside any notebook. Choose a suggestion to fill the
composer, then edit it or send it as it is. The questions you are still
using are listed under **Quick questions** on the Notebooks page. A question leaves the list a day
after you last used it, or when you choose **Done**; search still finds it, and sending it a
message brings it back. A question you bring back yourself, with undo or **Show on the home page**
in its menu, stays until you use it again. A question also stays listed while the tutor waits
for your answer.

A new notebook starts a lesson with your goal. The tutor explains one idea and saves the map
alongside the first exercise. Rename the notebook from the menu beside its title. Choose
**Move to notebook** in a session’s menu to bring it into a notebook.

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
  notebook recorded. If earlier ideas are due for review, you may get two or three quick
  questions on them before the new lesson.
- A topic is marked learned after you’ve answered its steps and verified a skill on your own.
  You can return to the completed lesson or start the next topic from the map.
- When the tutor changes the map, such as adding a missing topic, the change applies at once.
  **Undo** puts back the map from before its latest change, until you or the tutor edit it again.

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

Choose **Review** in Search or press `mod+alt+r` to see ideas due for review.
Choose a goal to review its ideas. Choose **Quick review** to work through a short set or
**Review with tutor** to start a session in that goal.
In **Quick review**, press Space or Enter to reveal the answer and `1`–`4` to rate your recall.
Choose **Repair with tutor** for help. A correct answer can also refresh related ideas.
Ideas you recall on your own come back later.
A missed idea comes back sooner.

## About you

**Settings → Tutor → About you** holds a few choices the tutor follows:

- **What you're after:** deep understanding, preparing for an exam, a skill to use, or the gist.
- **How often you study:** sets how soon ideas come back for review.
- **Teach in** and **Examples from:** the language to teach in, and things you care about for
  examples.
- **Diagrams** and **Explanations:** how often you want a diagram, and how much detail to include across short steps.

The tutor never spends a turn asking for these. When you tell it what you're after, it saves that
on the notebook's goal, so other subjects keep theirs. It only fills choices you left unset, never
changes one you made here, and never sets how often you study. The tutor keeps each explanation
short. Ask a follow-up whenever you want more detail.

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
