---
title: GitHub App
description: Register this Spantail's GitHub App, install it on your repositories, and remove it.
---

After this page your team can log work by commenting `@spantail 2h` on GitHub, once their repositories are
linked to projects.

Open **Settings → GitHub App**. Only instance admins see it.

Setting up GitHub takes three kinds of people:

1. **You, an instance admin**, register the app and have it installed — this page.
2. **Workspace admins** link repositories to projects in
   [GitHub repositories](/admin/github-repositories/).
3. **Each member** adds their GitHub account. See
   [Logging work from GitHub](/guides/tools/github-integration/#add-your-github-account).

## Register the app

Each Spantail has a private GitHub App of its own. GitHub must be able to reach your Spantail's address.

1. Choose the **Owner**: an organization, or your own account. The app can be installed only on the owner's
   repositories.
2. Choose **Register on GitHub** and confirm on GitHub.

![The Register the GitHub App card, with the owner and the Register on GitHub
button.](../../../assets/github/01-register-app.png)

There is nothing to copy. GitHub sends the app's keys straight to your Spantail, which stores them encrypted.

The app asks to read and write issues and pull requests, so it can read their titles and labels and reply to
comments. It does not ask for access to your code.

## Install it on repositories

GitHub asks where to install the app right after you register it. Choose the repositories your team works in.

To add repositories later, choose **Open on GitHub** and change the installation there. The accounts it is
installed on are listed under **Installed on**.

![The GitHub App page after registering: the app, and where it is
installed.](../../../assets/admin/github-app.png)

## Remove the app

**Remove…** deletes the registration from Spantail. `@spantail` comments stop working until you register again.
Linked repositories stay linked, so agent activity still goes to their projects, and everything already logged
stays.

To stop the comments on some repositories only, change or suspend the installation on GitHub instead.
