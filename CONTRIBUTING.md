# Contributing to Leaderboard for Orca

Pull requests are welcome.

- **Small changes**, such as a bug fix, a typo or clearer wording: open a pull request directly.
- **Bigger changes**, such as a new feature, a new permission or a different layout: [open an issue](https://github.com/WellyXY/leaderboard-for-orca/issues) first, so we can agree on the idea before you spend time on it.

## Get the code

1. Fork this repository on GitHub.
2. Clone your fork and make a branch:

```sh
git clone https://github.com/<your-name>/leaderboard-for-orca.git
cd leaderboard-for-orca
git switch -c my-change
```

There is nothing to build and there are no packages to install. The program that reads GitHub and works out the places is in `src`, what you see is in `panel`, and the tests are in `test`.

## Try it in Orca

You need Orca 1.4.300 or later.

1. If you already have Leaderboard for Orca installed, turn it off under Settings → Plugins. Your copy installs beside it, and both would use the same data folder, `~/.orca-leaderboard`.
2. Go to **Settings → Plugins → Add plugin → From a folder…**, enter the path of your clone and choose **Install**.
3. Read what the plugin may do and approve it. It runs as a normal program on your computer, with full access.
4. Open **Leaderboard** in the right sidebar.

To see edits as you save them, load your clone under **Settings → Plugins → ⋯ → Development folders…** instead.

## Check your change

Run the checks and the tests in your clone:

```sh
orca plugin validate .
orca plugin check .
orca plugin test .
```

The tests use made-up data and do not contact GitHub. If you change how something works, add or update a test in `test/leaderboard.test.mjs`. Also try your change in Orca, in the side panel and on the full page.

## Open a pull request

1. Commit your change and push the branch to your fork: `git push -u origin my-change`
2. On GitHub, open a pull request against `main`.
3. Say what changed, why, and how you tried it. For a visible change, add a screenshot.

Keep each pull request to one change. Leave the version number as it is; it changes when a new version is released.
