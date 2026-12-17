---
title: Backups
section: Administration
order: 9
routes: /admin/backups
who: Administrators (Backups)
summary: Nightly backups of the database and uploaded files, the copy off the server, Back up now, and the warning banner.
perms: backups.manage
---

## What is backed up

Every night (01:15 by default) a full copy of the **database** and the **uploaded files** (customer documents and photos, vouchers, the logo). Kept on the server for **14 days**; when set up, **copied off the server** to cloud storage, checked, and kept there for **90 days**.

## The page

- A green line when all is well, or a red **Backups need attention** box with the reasons.
- **Last good backup**: when, how long ago, database and file sizes, and whether it was copied off the server.
- **On this server**: the schedule (or *Switched off*), how long backups are kept, and any backup running now.
- **Off the server**: the bucket and host, folder, how long they're kept — or *Not set up* (without it, losing the server loses the backups too).
- **Recent backups**: the last 30 — **Started**, **How** (scheduled, or by whom), **Result**, **Database** and **Files** sizes, **Off the server** (copied, copy failed, copying, not set up), **Took**, **Detail** (file names or the error).

## Back up now

Takes one straight away — e.g. before a large data import or a recalculation. It appears in the list when it finishes (usually within a minute or two).

## Encryption and fingerprints

When the server has a backup encryption key (BACKUP_ENCRYPTION_KEY), copies are encrypted (AES-256) before they leave the server, so the cloud storage never holds readable customer data. **Off the server** shows whether this is on. Each backup's SHA-256 fingerprints (hover over its files in the list) prove later that a copy is the one taken.

## Restore tests

A backup you have never restored is a backup you hope works. At least every 90 days, whoever runs the server restores a recent backup onto a test server, checks it (customer and loan counts, the trial balance, a few documents) and you press **Record a restore test** with the result. Without a passed test in 90 days, Backups shows a warning.

## The red banner

Administrators see **Backups need attention** on every page when backups are switched off, the last one failed, none succeeded in the last 26 hours, they aren't being copied off the server (or not encrypted), or no restore test has passed in 90 days. Open Backups for the reason and tell whoever runs the server: switching backups on and setting up the cloud storage is done on the server, not here.

## Restoring

Backups can't be downloaded from this page. Restoring replaces **all** current data, so it's done on the server by whoever runs it (deployment guide → Restore).
