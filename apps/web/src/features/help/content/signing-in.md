---
title: Signing in, passwords and two-step sign-in
section: Getting started
order: 2
routes: /security
who: Everyone
summary: Signing in, choosing your own password, two-step sign-in with an authenticator app, location, and signing out.
---

## Sign in

1. Open the web address your administrator gave you (it starts with https://).
2. Type your **Username** — your work email address — and your **Password**.
3. Tick **Remember me** only on a device that is yours alone.
4. Click **Sign in**.

If two-step sign-in is on for you, you are then asked for the six-digit **Code from the app** (see below).

> [!warning]
> Five wrong passwords or codes in a row lock your account for 15 minutes. An administrator can unlock it sooner under [Users](help:users).

## Your first sign-in: choose your own password

When an administrator creates your account, or sets a new password for you, you must replace it before you can do anything else. The **Choose your own password** screen asks for:

- **Password you were given** — the one the administrator told you.
- **New password** and **Type it again** — at least 10 characters, with letters and numbers. Don't reuse a password from another site.

Nothing else works until this is done. The Users list shows *New password due* beside your name until you do.

## Forgotten password

There is no self-service reset. Ask your branch manager or administrator to set a new password for you under Administration → Users; you then choose your own at the next sign-in.

## Two-step sign-in

Two-step sign-in protects your account even if someone learns your password: after the password, you type a code from an authenticator app on your phone (Google Authenticator or Microsoft Authenticator). The code changes every 30 seconds.

Some roles must use it (an administrator sets which under [Compliance → Settings](help:compliance); recommended for administrators, accountants and branch managers). Anyone can turn it on for themselves.

### Turning it on

1. Your name at the top right → **Two-step sign-in** (or the set-up appears by itself when your role requires it).
2. Click **Turn on**. A QR code appears.
3. In the authenticator app, add an account and scan the QR code.
4. Type the six-digit **Code from the app** and click **Turn on two-step sign-in**.
5. Eight **recovery codes** appear — only now. Click **Download** or write them down and keep them somewhere safe, **not on the same phone**. Each code lets you sign in once if you lose the phone.

### Signing in with it

After your password, type the code the app shows for *SikaDesk*. If the code is refused, check the phone's clock is set to automatic.

### New recovery codes, or turning it off

On the Two-step sign-in page:

- **New recovery codes** → type a code from the app → **Make new codes**. The old codes stop working.
- **Turn off** → your **Password** and a **Code from the app (or a recovery code)** → **Turn off**. A role that requires it will ask you to set it up again at the next sign-in.

### Lost your phone?

Sign in with one of your recovery codes instead of the app code, then turn two-step sign-in off and on again with the new phone. No codes left? An administrator can **Reset two-step** for you under [Users](help:users) — they should check it is really you asking first.

## Location

The first time you open SikaDesk, the browser asks whether to share your location. Choose **Allow**: your actions then show where they were done in the [audit log](help:audit-log).

- For most roles, refusing still lets you work; your actions show *Not shared*.
- Roles marked **Location required** (Loan officer, by default) see **Turn on location to continue** until the device shares its position, and cannot record payments or change anything without a position less than 15 minutes old. Viewing is not affected.

If location is blocked: tap the icon beside the web address (padlock or settings) → Permissions → Location → **Allow**. On an iPhone: Settings → Privacy & Security → Location Services. Switch on location (GPS) in the phone's quick settings, then tap **Try again**.

## Your account menu

Your name and role at the top right open:

- **Change password** — your current password, then the new one twice.
- **Two-step sign-in** — as above.
- **Sign out** — signs you out of this device only.

## Where you are signed in

**Two-step sign-in** also lists every device you are signed in on, with when it signed in and was last used. **End** one you don't recognise or no longer use (a lost phone, a shared computer), or **Sign out everywhere**.

## Signed out when idle

If you don't press a key, click or touch the screen for 15 minutes (set in [Compliance settings](help:compliance)), you are signed out and the sign-in page says why. Screens that refresh themselves don't count as use. Anything not yet saved is lost, so save before you step away.

> [!tip]
> Always sign out on a shared computer. On your own phone, staying signed in is fine.
