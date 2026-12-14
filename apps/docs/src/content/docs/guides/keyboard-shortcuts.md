---
title: Keyboard shortcuts
description: Keyboard shortcuts for navigating and acting in the web UI.
---

The web UI has a few single-key shortcuts for common actions. They work when
you're **not** typing in a text field and **no** dialog or menu is open.

| Key | Action |
|---|---|
| <kbd>C</kbd> | Create a new item for the current screen — a work entry on Home and project pages, a report on the reports screen. |
| <kbd>J</kbd> | Move the selection **down** in a list. |
| <kbd>K</kbd> | Move the selection **up** in a list. |
| <kbd>O</kbd> | Open the highlighted item. |
| <kbd>X</kbd> | Check or uncheck the highlighted row, in lists with bulk selection. |
| <kbd>S</kbd> | Star or unstar the open message, in Messages. |
| <kbd>E</kbd> | Archive the open message, or move it back to the Inbox. |
| <kbd>D</kbd> | Move the open message to Trash (or restore it) in Messages; on an agent's sessions list, delete the checked sessions (asks first). |

The list shortcuts (<kbd>J</kbd> / <kbd>K</kbd>) apply to the lists that
support selection, such as the tabs on Home and on a project page, the reports
list, your inbox, and an agent's sessions list. In the tabs on Home and on a project
page, <kbd>J</kbd> / <kbd>K</kbd> open the selected item in the detail panel right
away, so <kbd>O</kbd> is only for lists where moving doesn't open, such as an
agent's sessions list.

In Messages, <kbd>S</kbd>, <kbd>E</kbd>, and <kbd>D</kbd> act on the open
message — star, archive, and move to Trash. Each one toggles, so in the
Starred, Archive, or Trash folder the same key reverses it. Archiving or
trashing advances the selection to the next message and opens it, so you can
clear a run of messages from the keyboard; at the end of the folder the reading
pane closes.

While a detail panel is open — an item in a tab on Home or a project page, or a
session on an agent's activity page — <kbd>↑</kbd> / <kbd>↓</kbd> move through the list live,
updating the panel as you go.

On an agent's sessions list, <kbd>X</kbd> builds a bulk selection of your own
sessions. While sessions are checked, <kbd>C</kbd> opens the Log Work dialog
prefilled from the selection (and links the created entry to those sessions),
and <kbd>D</kbd> asks to delete them. Both stay inactive while the selection
mixes projects or exceeds the per-entry limit, just like the corresponding
buttons.

## Formatting Markdown

Text fields written in Markdown — work entry and report notes, the message sent
with a report, and discussion comments — have a small formatting toolbar
(bold, italic, code, link, bulleted list) that wraps the selected text in
Markdown syntax, and a **Preview** tab that shows how it will render. While
typing in one of them:

| Key | Action |
|---|---|
| <kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>B</kbd> | Bold the selection (again to remove). |
| <kbd>⌘</kbd>/<kbd>Ctrl</kbd> + <kbd>I</kbd> | Italicize the selection (again to remove). |
