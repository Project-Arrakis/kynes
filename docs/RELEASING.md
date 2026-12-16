# Releasing

This repository follows the organization's release requirement, Requirement 34: one release scheme for every repository. This page is Kynes's side of it: what the files are, what the maintainer runs, and what an installation pins to. The words *operator* (decides and approves), *maintainer* (runs the tag and release commands) and *Admin* (the GitHub role) are the requirement's.

## The scheme in short

- Versions are SemVer. A tag is `vX.Y.Z` (final), `vX.Y.Z-beta.N` (feature-complete, deployed to a test target) or `vX.Y.Z-rc.N` (frozen except fixes, every check green, evidence complete). `-alpha.N` exists but is never published. The stage is dotted (`rc.10` sorts above `rc.9`).
- **`package.json` and `package-lock.json` hold the target `X.Y.Z`, never the stage.** The stage lives only in the tag.
- **The final is the same commit as the last accepted `-rc.N`**, tagged again. A fix is a new commit and the next `-rc.N`. Anything that is deployed needs at least one `-rc.N` before its final.
- Tags are annotated, made on a commit that is on `main`, and never moved, renamed or deleted (a documented emergency repair approved by the operator is the one exception). A mistake is answered by a new tag.
- Only a final release is marked Latest. Production runs a final tag only.
- **Tagging is publishing**: pushing the tag runs `.github/workflows/release.yml`, which creates the GitHub release and, for a final, posts the news to Discord when the secret is set.

## The files

| File | What it does |
|---|---|
| `package.json`, `package-lock.json` | The target version (both version fields of the lockfile). |
| `scripts/release-check.js` | The tag check and the pre-tag check, the release notes from `CHANGELOG.md`, the check-run gate, and the lookup of the candidate behind a final. Standard library only; it changes nothing. |
| `.github/workflows/release.yml` | On a `v*` tag (or run by hand with an existing tag): verify, then create or resume the release as a draft, fill the notes, promote assets for a final, publish; then, for a final that this run published, announce it on Discord. |
| `test/release-check.test.js` | The tests of the script. |
| `scripts/discord-announce.js` | The release news for Discord (see "Release news on Discord" below). Standard library only. |
| `test/discord-announce.test.js` | The tests of that script (no network: the post takes an injected fetch). |
| `scripts/release-dispatch.js` | The release notification for a repository that follows releases (see "Telling repositories that follow releases" below). Standard library only. |
| `test/release-dispatch.test.js` | The tests of that script and of the `notify` job (no network: the send takes an injected fetch). |
| `test/release-notes-format.test.js` | The tests of the release-notes format and the pull request cross-check. |
| `docs/discord/X.Y.Z.md` | The short text of the Discord post for a release (plain text, at most 1,500 characters). |
| `docs/KNOWN-ISSUES.md` | The living list of what is wrong or unfinished; each release copies it into its notes. |

The tag check fails unless: the tag has the right shape; `package.json` at the commit equals the tag without `v` and without the stage, and so do both version fields of `package-lock.json`; `CHANGELOG.md` at the commit has a `## [X.Y.Z] - YYYY-MM-DD` section; the commit is on `origin/main`; the tag is annotated and points at that commit; and, for a final tag, an `-rc.N` tag of the same `X.Y.Z` points at the same commit. The workflow also requires every check run of the commit to have finished and succeeded, and the `test` check to be among them.

## The release notes are the formal record

Kynes is public and its players read the release page, so the notes of a release are its **formal, official record**: they say **everything** that changed, plainly, and never hide a removal, a reversal or a known problem. They are the release's section of `CHANGELOG.md` (the workflow publishes that section as the release page; `node scripts/release-check.js notes` prints it, with "Released DATE." on top and each heading one level up). The page lists only that release's changes. It has **no TL;DR, no introduction, no editorial text and no emojis**, and it does not announce plans the maintainers have not decided: only facts. From 0.1.3 the section has this shape, and the pre-tag check fails without it (older releases keep the format they went out in):

1. **`### Added`, `### Changed`, `### Fixed`, `### Removed`** (the ones that apply), each split by area with `####` headings (for example Look and feel, Storms, Navigation and legend, Names, Docs). The section starts with its first `###` heading: nothing comes before it, and the only `###` headings are the six of this list, each once and in this order (a `### Highlights` or `### Summary` fails the check). One line per change, player-facing, with its issue and pull request numbers in brackets. A removal is always listed under Removed, never folded into Changed. Say what is an estimate or was not checked.
2. **`### Known issues`**: what is still wrong or unfinished, taken from [KNOWN-ISSUES.md](KNOWN-ISSUES.md) as it stands on the day (write "None known." when there is none). Update KNOWN-ISSUES.md in the release pull request. The check requires the section but does not compare it with KNOWN-ISSUES.md: that is the reviewer's job.
3. **`### Pull requests in this release`**: a table of every pull request of the release, `| PR | What |`, with the issue numbers in the What column. It must be a real markdown table (checked): a header row with a PR column, a separator row (`| --- | --- |`) and a row per pull request that starts with its number or, with no pull request, its 7-character commit id; prose or a list under the heading fails. A pull request is listed by the first cell of its row (`99`, `#99` or `PR 99`): a number in the What column is a mention and does not count.

**The Discord text is a separate file.** The short text of the Discord post is `docs/discord/X.Y.Z.md`: plain text, 20 to 1,500 characters (checked: no `**` bold, no `[text](link)` and no address (`https://`, `http://` or `www.`), also when it is hidden in a `<...>` or an invisible character, which the post strips; a bare domain without `www.` and other markup are not checked, so write plain sentences), saying what players will notice and what is still open; the post adds the link to the release page. It never goes on the release page, and the pre-tag check fails when the file is missing, too long or marked up, and when the release notes contain a TL;DR (`node scripts/release-check.js discord --tag vX.Y.Z` prints the file).

**No private tools in public text (checked).** Neither the release notes nor the Discord text may name the private tools the project was checked against: the check fails on the word for the first one in the singular, on the second one's name, and on the names of the two private projects. Write it neutrally ("as in the game", "calibrated sizes"). The game's skill trainers (plural) are the NPCs and are fine, and so is Sietch Tabr, a place in the game. A repository test keeps the repository's own text clean in the same way.

**The cross-check.** The pre-tag check lists the commits after the previous final tag on the commit being released (`git log --first-parent`, the `(#N)` a squash merge puts at the end of the subject) and fails, naming the pull request, when its number is not in the first cell of a table row. Only the release pull request of this version (the newest commit whose subject starts "Release X.Y.Z:") is exempt (its number is not known when the table is written; add it to the release page afterwards). A commit that has no pull request number must have its 7-character id in the table. The check also fails, and says why, when no earlier final tag is reachable (a clone made without tags: run `git fetch --tags`) or when the clone is shallow (`git fetch --unshallow --tags`), because the list of pull requests would be wrong; it is never skipped in silence. The check is a floor, not the notes: read the table against the changes before tagging.

## Cutting a release (the maintainer)

Nothing below is run by this repository's automation except the workflow after the tag is pushed. `<FULL_SHA>` is the full 40-digit commit id of the merged release PR.

1. **Release PR** (branch `release/X.Y.Z`, own issue; the notes in the shape above, `docs/discord/X.Y.Z.md`, and `docs/KNOWN-ISSUES.md` brought up to date): set `package.json` and `package-lock.json` to `X.Y.Z` (`npm version X.Y.Z --no-git-tag-version`); in `CHANGELOG.md` move the entries under `## [X.Y.Z] - date` (the PR's merge date; the final does not change the file) and keep `## Unreleased` above it; link the evidence. The three audit layers of Requirement 20 apply to it as to any change. Merge it.
2. **Pre-tag check**, on the merged commit, before any tag exists:

   ```
   git fetch origin --tags
   node scripts/release-check.js check --tag vX.Y.Z-beta.1 --ref <FULL_SHA> --pre-tag
   node scripts/release-check.js notes --tag vX.Y.Z-beta.1 --ref <FULL_SHA>
   gh api "repos/<OWNER>/<REPO>/commits/<FULL_SHA>/check-runs?per_page=100" --paginate > runs.json
   node scripts/release-check.js checks --json runs.json --require test
   ```

   Each must print `ok` (or the notes). The pre-tag check also fails when the tag name is already taken: a tag is never moved, take the next number. The last command is the same check-run gate the workflow runs after the tag exists; a red or unfinished check there would leave a tag that cannot be released, so it is run here first. Tag creation is the last step: do it only when all of this passes and the candidate is ready to publish.
3. **Tag the candidate** (Admin only, once the tag ruleset is on):

   ```
   git tag -a vX.Y.Z-beta.1 <FULL_SHA> -m "kynes X.Y.Z beta 1"
   git push origin refs/tags/vX.Y.Z-beta.1
   ```

   The workflow creates a draft, writes the notes from the changelog section, and publishes a pre-release that is not Latest. If a step fails (an attach, the notes), fix the cause and run the workflow again from the Actions tab with the tag as input: it resumes the same draft and never moves the tag. A release that is already published is left alone.
4. **Run the candidate on the test target** (`--target test` wherever an apply script has one), record the evidence, and the operator's acceptance in the release evidence file. A fix goes in as an ordinary PR that adds its line under the same `## [X.Y.Z]` section, and the next candidate is tagged. A beta that is accepted is **not** promoted: its commit gets `-rc.1` (a second run on the test target, nothing changed), and a final is only ever cut from an `-rc.N`.
5. **Promote**: the final is the same commit as the last accepted `-rc.N`.

   ```
   node scripts/release-check.js check --tag vX.Y.Z --ref <FULL_SHA> --pre-tag
   git tag -a vX.Y.Z <FULL_SHA> -m "kynes X.Y.Z"
   git push origin refs/tags/vX.Y.Z
   ```

   The check refuses a final whose commit is not the commit of an existing annotated `-rc.N` tag of the same version. Kynes publishes no files today (the image is built by the installer), so there is nothing to promote; the workflow stops instead of copying if a candidate ever has assets, because the checksum check of the promotion is not written yet. It writes the same notes and publishes the final as Latest.

A production emergency may shorten only the time a candidate spends on the test target. It never skips the `-rc.N`, the same-commit rule or the evidence, and the shortening, its reason and the operator's approval are recorded in the evidence.

## Release news on Discord

When a **final** release is published, the last job of the release workflow (`announce`) posts one message to a Discord channel. **The post is public**: anyone who can read the channel sees it, so the text must be fit for players.

- **What is posted:** one embed with a title ("Kynes patch notes: vX.Y.Z"), the text of **`docs/discord/X.Y.Z.md`** (see "The release notes are the formal record" above: plain text, 20 to 1,500 characters, checked by the pre-tag check) and a link to the release page, which is the formal record and lists **everything** that changed. The changelog and the release notes are never read by the post. The text is sent as plain text: `*`, `_`, `~`, `|` and backticks are shown as written (the post puts a backslash before them), so is a `#`, `>` or `-#` at the start of a line; a line that starts with `- ` stays a list. Nothing in it can ping anyone, invisible and direction-changing characters are removed and Discord's `<...>` tokens are dropped. A link or address (`https://`, `www.`) in the file is refused by the pre-tag check and by the post, which adds the one link to the release page itself. The whole post stays within 1,800 characters (a longer text loses whole lines from its end and keeps its first paragraph and the link).
- **Where the text comes from:** only that file. A release without it cannot be tagged (the pre-tag check fails), and if the file is somehow missing at post time the step prints a warning and posts nothing; the release itself is not affected. Write it so it stands alone and says what players will notice and what is still open; a change left out of it is still on the release page, which the post links to.
- **Candidates are never announced** (beta, rc, alpha), and a re-run of the workflow for a release that is already published posts nothing: only the run that publishes a final does. To post again on purpose (for example after a warning that the post failed), re-run only the `announce` job from the Actions page; that is the one way to repeat it, and it posts a second message if the first one did arrive.
- **A first look needs no secret:** `node scripts/discord-announce.js build --tag vX.Y.Z --text docs/discord/X.Y.Z.md --repo OWNER/REPO` prints the message (the JSON a webhook takes) and posts nothing. Check it before tagging a final.
- **It can never fail a release.** The job has `continue-on-error`. Without the secret the step prints `DISCORD_RELEASE_WEBHOOK_URL not set: skipping`; a value that is not an `https://` webhook address on `discord.com`, `discordapp.com`, `ptb.discord.com` or `canary.discord.com` (path `/api/webhooks/ID/TOKEN`) is refused; a network error, a timeout (10 s) or a non-2xx answer prints a warning. The warning is a `::warning::` annotation, so it shows on the run page: look there after each final release. None of the messages holds the webhook address.

**Setting the secret (the owner).** The address is stored as a secret of a GitHub **environment** named `discord-release`, not as a repository secret: a repository secret can be read by a workflow on any branch that someone with write access pushes, an environment secret only by a job that the environment lets run. In Discord: the channel's settings, Integrations, Webhooks, New Webhook, choose the channel, copy the webhook address. In GitHub: this repository's Settings, Environments, New environment, name `discord-release`; under "Deployment branches and tags" choose "Selected branches and tags", add a rule of type Tag with the pattern `v*` (and no branch rule); under Environment secrets add `DISCORD_RELEASE_WEBHOOK_URL` with the address as the value. Do not add it under repository secrets. The owner does this in the two web pages, **before the first final release**: GitHub creates a missing environment by itself the first time a job names it, and it then has no rule, so create `discord-release` with its Tag rule first. If `discord-release` already exists, open it and add the Tag rule `v*` before adding the secret. The rule only means something because tag creation of `v*` is limited to repository administrators (the ruleset `release tags creation: admins`): only an administrator can start a run that the rule lets into the environment, and if that ruleset is ever loosened the environment's rule no longer protects the secret. Nobody pastes the address into a chat, an issue, a pull request, a file or a log: anyone who has it can post to the channel as the webhook. Two limits follow from the tag rule: a run started by hand on `main` (the way to resume a release, see above) is refused the environment, so the `announce` job cannot post then (the release itself is unaffected), and the news for that release is posted by hand if wanted (below).

**Try it on a private channel first.** Before the first final release, create a webhook on a private test channel and run `post` once from your own machine with the text of the coming release (or a draft of it) and that webhook's address in `DISCORD_RELEASE_WEBHOOK_URL` for that one command: see how the message looks, then delete that test webhook in Discord and set the real one as the environment secret. The first real post is public.

**Rotating it.** Do this after any suspected leak, and whenever the people who could see the secret change: in Discord delete the webhook (that stops the old address at once), create a new one for the channel, and set the environment secret again to the new address (Settings, Environments, `discord-release`, the secret, Update). Nothing else changes: the next final release posts through the new webhook. A leaked address lets anyone post to the channel.

**When the news was not posted** (no secret, a warning on the run, a resume run on `main`, or the `announce` job skipped): look at the message with `build`, and if it should go out, the owner runs `post` on their own machine with the address in the environment variable `DISCORD_RELEASE_WEBHOOK_URL` for that one command (typed into their own shell, never into a file or a chat): `node scripts/discord-announce.js post --tag vX.Y.Z --text docs/discord/X.Y.Z.md --repo OWNER/REPO`. Or re-run only the `announce` job when the release run itself published the final.

## Telling repositories that follow releases

The last job of the release workflow (`notify`) tells one other repository that a release was published, so a site that embeds the map can follow releases without anyone remembering to tell it. It does nothing until the owner sets it up, and it can never fail a release.

- **What is sent:** one `repository_dispatch` event with the event type `kynes-release` and the payload `{"tag": "vX.Y.Z"}` and nothing else: no commit, no notes, no names. A final and a candidate (`-beta.N`, `-rc.N`) are both sent; an alpha never is (it is never published). What the receiving repository does with it is its own business (for example: pin only finals, and run a check on a candidate). A re-run of the workflow for a release that is already published sends the event again; that is the way to repeat a send that failed.
- **It can never fail a release.** The job has `continue-on-error` and runs only after the release job of the same run succeeded. Without the settings below the first step prints one `::notice::` line and the other two steps are skipped. A refusal, a network error, a timeout (10 s) or an answer other than 204 prints one `::warning::` line; the request is not retried, a redirect is not followed and the answer's body is never read or printed.
- **The credential is a GitHub App, not a personal token.** Its token is made inside the job, lives until the job ends (and is revoked then), covers **one repository** (the receiving one) and holds one permission: **Contents: Read and write** on that repository, which is the smallest permission the "create a repository dispatch event" call accepts. Because that permission can also change files in the receiving repository, keep the app installed on that one repository only and protect that repository's branches. A personal token would act as a person, would not expire, and could reach whatever that person can.
- **Setting it up (the owner).** 1) Create a GitHub App in the account that owns the receiving repository: no webhook, the repository permission *Contents: Read and write* and nothing else, installable only on that account. Install it on the **one repository** that receives the event. 2) In this repository, Settings, Environments, create the environment **`release-notify`**, limit its deployment to tags `v*` (the same rule as `discord-release`: a branch push cannot read its settings), and set in it the secret `RELEASE_NOTIFY_APP_KEY` (the app's private key, a whole PEM file), the secret `RELEASE_NOTIFY_REPO` (`owner/name` of the receiving repository; a secret so that a public run log shows `***`) and the variable `RELEASE_NOTIFY_CLIENT_ID` (the app's client ID). Not repository secrets. 3) The receiving repository needs a workflow on `repository_dispatch` with the type `kynes-release`; it must treat `github.event.client_payload.tag` as data (check that it has the shape `vX.Y.Z` or `vX.Y.Z-beta.N` or `-rc.N` before using it, and never put it into a shell command unquoted).
- **Rotating it.** After any suspected leak, and whenever the people who could see the secret change: in the app's settings generate a new private key, update the environment secret `RELEASE_NOTIFY_APP_KEY`, then delete the old key. The tokens it made last one hour at most.
- **A first look needs no secret:** `node scripts/release-dispatch.js check` with the settings in the environment variables `DISPATCH_REPO`, `DISPATCH_CLIENT_ID` and `DISPATCH_HAVE_KEY=true` says whether the job would send; without them it says what is missing.
- **It is not a gate.** The notice and the warning are the only way it shows a problem; nothing waits for the receiving repository, and its failure is never this repository's failure.

## Installing and updating (the operator)

Production takes a final tag only; a test target also takes a candidate tag. Install from a checkout of the tag, never from the moving `main`: `git fetch origin --tags && git checkout --detach <tag>` (see [deploy.md](deploy.md)), and write down the tag, the full commit id (`git rev-parse HEAD`) and the date. Rollback is the previous tag written down at the last update. Any script that installs or updates the service takes the tag (`--tag vX.Y.Z`), prints the tag and the commit it resolved to in its dry run, refuses a bare commit id on production, and records what it applied and what it replaced. State outside git (the environment file, the key, the pictures folder) is not covered by a tag: back it up first.

## Not yet in place

Signed tags, build-provenance attestations and an SBOM are on the security roadmap and not required yet; a tag gives traceability, not authenticity. Branch protection for `main` (this repository has none today), the tag rulesets and "Immutable releases" are repository settings that the operator owns; the maintainer applies them (the JSON is in the adoption pull request).
