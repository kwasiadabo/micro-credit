---
title: Sikaba chat history
section: Administration
order: 14
routes: /admin/sikaba
who: Administrators only (Sikaba chat history)
summary: Every conversation staff have had with Sikaba: who asked what, when, on which screen, and what Sikaba answered.
perms: sikaba.history
---

## What it shows

Every question put to [Sikaba](help:sikaba) is kept with its answer. This screen lists the **conversations**, newest first. A conversation runs from a person's first question until they click **New conversation** (or open a new browser tab).

| Column | Means |
|---|---|
| Staff member | Who asked (name and username). |
| First question | How the conversation began. |
| Questions | How many questions it holds. |
| Started / Last question | When the first and the latest questions were asked. |
| Started on | The screen the person was on when they first asked. |

## Finding a conversation

- **Words in a question or answer**: e.g. *top up* finds every conversation where Sikaba was asked or explained a top-up.
- **Staff member**: one person's conversations.
- **From** / **To**: when the questions were asked.

## Reading one

Click a row. Each question shows **when it was asked** and the screen it was asked on, and each answer shows when it was given. An answer marked *Stopped by the user*, *Declined* or *Error* was cut short or not given. **All conversations** goes back to the list.

## Who can see it

Only roles with the **Sikaba chat history** responsibility, which only the Administrator role has at first (see [Roles & responsibilities](help:roles)). Staff are told in the Sikaba panel that their chats are kept and that administrators can read them. Each time a conversation is opened, *sikaba.history_view* goes in the [Audit log](help:audit-log) with whose conversation it was.

> [!tip]
> The history shows what people find hard. If many people ask the same thing, it may be worth a word at the next staff meeting, or a change to a setting.
