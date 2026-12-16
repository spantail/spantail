---
title: Email & sign-in
description: Let Spantail send email, and choose how people sign in.
---

After this page Spantail can send invitations, and people sign in the way you choose.

Open **Settings → Email & sign-in**. Only instance admins see it. Switches apply at once; choose **Save** after
typing. Each item shows **On**, **Off**, or **Needs setup**.

## Email

Spantail sends email for two things: invitations, and resetting a password. Without it, you
[add people yourself](/admin/users/#add-a-user) and hand them a password.

![The Email card: Send email, the sender address, and the sender
name.](../../../assets/admin/email.png)

Set up sending in Cloudflare first. It needs the Workers Paid plan.

1. In the Cloudflare account that runs Spantail, open **Compute & AI → Email Service → Email Sending → Onboard
   Domain** and add your domain. The domain has to be in that same account. See
   [Cloudflare's guide](https://developers.cloudflare.com/email-service/get-started/).
2. In Spantail, turn on **Send email**.
3. Enter a **Sender address** in that domain, and a **Sender name** if you like. Choose **Save**.

While it says **Needs setup**, no email is sent.

## Sign-in methods

People can sign in with **Google**, **GitHub**, or a **password**. We recommend Google or GitHub: there is no
password to hand over, reset, or leak.

![The Sign-in methods card: Google, GitHub, and Password, and who can join without an
invitation.](../../../assets/admin/sign-in.png)

### Google and GitHub

Each one shows **Needs setup** until its credentials are on the server. Whoever runs your deployment sets them; see
[Sign in with Google or GitHub](/self-hosting/configuration/#sign-in-with-google-or-github). Then turn it on here.

### Who can join without an invitation

With Google on, enter your company's domains under **Google: who can join without an invitation**, one per line.
Anyone with a Google account in them can join by signing in. Leave it empty to have everyone invited.

### Turn off password sign-in

1. Turn on **Google** or **GitHub**.
2. Add that account to your own in **Settings → Sign-in**, so you are not locked out.
3. Turn off **Password** and confirm. The message says how many people use only a password. From then on they sign in
   with the Google or GitHub account of the same email.

Nobody is signed out. Passwords can't be used, changed, or reset while it is off, but they are kept, and work again
if you turn it back on. You can't turn off the last method that works, or the one you use yourself.

If Google and GitHub both stop working, for example because their credentials were removed from the server,
password sign-in works again until one is back.
