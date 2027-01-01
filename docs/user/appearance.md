# Appearance

aprende opens in dark mode. Cyan marks the current step and the next action. Green marks a
correct answer and coral marks a miss. You can also tell them apart by their symbols.

Choose **Light**, **Dark** or **System** in **Settings → Appearance**. System follows your
device. Each browser or desktop installation remembers its own choice.

**Cmd+Option+Shift+A** on macOS or **Ctrl+Alt+Shift+A** on Windows/Linux cycles through
System, Light and Dark. [Customize the shortcut](./keybindings.md#edit-the-configuration-file)
on the machine running aprende.

## Math

Turn on **Render math** in **Settings → Appearance** to typeset LaTeX in messages and Markdown
previews on web, desktop, and mobile. It reads `$…$`, `$$…$$`, `\(…\)`, and `\[…\]`, outside of code.
Fenced `math` blocks also render. Formulas work in tables, including absolute-value bars.
Dollar amounts such as `$5 and $10` stay text; write `\$` to keep any other dollar sign literal.
Wide formulas scroll horizontally while the surrounding text wraps. Copying a formula or
exporting a table preserves the TeX.

The composer keeps TeX source editable, including when rich text is enabled. The Render math
preference is saved separately on each device.

## Motion

The main sidebar, right panel, and terminal drawer open and close immediately. Moving between
threads always snaps to the selected thread's panel state without replaying its transitions.
