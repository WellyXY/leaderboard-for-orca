# Leaderboard for Orca

A leaderboard for the people who contribute to [stablyai/orca](https://github.com/stablyai/orca), inside Orca. It shows who got the most pull requests merged and the most 👍 votes, over the last 7 days and today, and where you stand.

This is an unofficial community plugin. It isn't made or endorsed by the Orca team.

![The leaderboard page](images/cover.png)

The people in the pictures on this page are made up.

## Install

You need Orca 1.4.300 or later. To count votes you also need the [GitHub CLI](https://cli.github.com), signed in with `gh auth login`.

**From Orca:** open Settings → Plugins, search for "Leaderboard for Orca", and install it.

**From a terminal:** use the owner and name in this repository's address.

```sh
orca plugin install <owner>/<repository>
```

Orca shows what the plugin can do and prints a command ending in `--approve <fingerprint>`. Run that command to approve the plugin and finish.

**From a folder:** download this repository and run `orca plugin install /path/to/the/folder`, then approve it the same way.

Then open **Leaderboard** in the right sidebar. The first reading of GitHub can take a few minutes, and the page shows how far it is. After that the last ranking shows at once.

## Your place

The "You" card uses the GitHub login that `gh` is signed in with. To follow another name, type it under Settings → Plugins → Leaderboard for Orca → Your GitHub name.

## How places are worked out

Score = pull requests merged + votes received.

- **Pull requests merged:** your pull requests merged into `main` of `stablyai/orca` in the period.
- **Votes received:** 👍 reactions given in the period to your issues and pull requests there, whenever those were opened. Your own 👍 on your own work doesn't count.
- **Periods:** "7 days" is today and the six days before it. Days start at midnight Pacific Time for everyone.
- **Ties:** the same score shares a place, and the next place is skipped (1, 2, 2, 4).
- Bots aren't ranked, and their votes don't count.

If votes can't be read, people are ranked by merged pull requests only, and the page says so.

## Why it asks for full access

Orca runs this plugin's code as a normal program on your computer, so it asks you to trust it with full access. The plugin needs that for three things:

- **To run `gh`.** It asks GitHub for public pull requests, issues, 👍 reactions, names and picture addresses, and for your login name. `gh` keeps your sign-in: the plugin never asks for, sees or stores your token or password. It never writes to GitHub.
- **To keep the last ranking** in the `.orca-leaderboard` folder in your home folder.
- **To run `orca`** when you press "Open full page". That creates one small file in the same folder, opens it in a tab, and hides the row Orca adds to the sidebar for that folder.

It connects only to GitHub: through `gh`, to `api.github.com` when `gh` can't be used, and to `avatars.githubusercontent.com` for profile pictures. It has no tracking and no server of its own.

It reads GitHub only while you use the page, at most every 4 hours unless a reading failed. It stops before your hourly GitHub allowance drops below 1,500, so your other tools keep working.

To use it without your GitHub login, turn off "Use this computer's GitHub login" in its settings. Votes aren't counted then.

## Remove it

Uninstall it under Settings → Plugins, or find its key with `orca plugin list` and run:

```sh
orca plugin uninstall <key>
```

Its data stays until you delete it:

```sh
rm -rf ~/.orca-leaderboard
```

## Problems

- **"Votes need a GitHub sign-in on this computer":** run `gh auth login`.
- **"Paused, to leave GitHub requests for your other tools":** wait until the time shown.
- The plugin has been tried on macOS only.

## Contributing

Pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to try your change in Orca and send it.

## License

MIT. See [LICENSE](LICENSE).
