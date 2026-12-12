# Deploy racegoal on every push to main — design

Feature 002-deploy-on-push. Status: approved 2026-12-12, implemented.

## Problem

Coolify runs on harbor and is tailnet-only. The racegoal app (Coolify uuid
`sex62i5mvc2sunlb0ngkk2r1`) is a **Dockerfile** build pack app that Coolify
builds from the public repo `nschmoller/racegoal`, branch `main`, with
`git_commit_sha = HEAD`. It has no webhook and no GitHub App source, so a push to
main does nothing. Production stays on the last commit someone deployed by hand.
On 2026-12-11 it was on `fa45076` while main was at `f904f9d`.

## Goal

Every push to `main` (and a manual `workflow_dispatch`) runs the test suite. If
the tests pass, the workflow tells Coolify to build and deploy **exactly the
pushed commit**, then waits for the outcome and fails the run if the deploy
fails. A `pull_request` event never triggers it.

## Design

### `.github/workflows/deploy.yml`

```
on:
  push: { branches: [main] }
  workflow_dispatch:
    inputs:
      sha:   # optional: an existing commit to (re)deploy, e.g. a rollback; skips tests
concurrency: { group: deploy-production, cancel-in-progress: false }
permissions: { contents: read }     # workflow default; deploy adds id-token: write

jobs:
  test:    # skipped for a sha dispatch
    runs-on: ubuntu-latest, timeout 10 min
    checkout → setup-node (.nvmrc = 24, npm cache) → npm ci → npm run check
  deploy:
    needs: test; runs when test succeeded, or test was skipped for a sha dispatch;
    only when github.ref == refs/heads/main
    runs-on: ubuntu-latest, timeout 15 min
    permissions: contents read, id-token write
    1. checkout
    2. validate the sha (inputs.sha || github.sha) as ^[0-9a-f]{7,40}$
    3. tailscale/github-action (pinned by commit SHA): OIDC login with
       oauth-client-id = secrets.TS_OAUTH_CLIENT_ID, audience = secrets.TS_AUDIENCE,
       tags tag:ci, ping 100.104.173.27 (harbor)
    4. scripts/coolify-deploy sex62i5mvc2sunlb0ngkk2r1 <sha>  (env COOLIFY_TOKEN)
```

- **No `pull_request` trigger.** Forks can't trigger `push` here, and
  `workflow_dispatch` needs write access. The deploy job also checks
  `github.ref == 'refs/heads/main'`, so a dispatch on another branch deploys
  nothing. The Tailscale trust credential only accepts tokens whose subject is
  this repo's `refs/heads/main`, so the tailnet stays closed even to a workflow
  someone adds in a PR.
- Third-party actions (`tailscale/github-action`) are pinned by commit SHA
  because the deploy job holds `COOLIFY_TOKEN`. First-party actions are pinned
  by SHA too, for consistency. The version is the newest that is at least
  14 days old (the infra rule for vendor code).

### `scripts/coolify-deploy`

This is an adaptation of giftstack's `scripts/coolify-deploy` for a git-built app:

1. `GET /applications/<uuid>` and remember the current `git_commit_sha` (today
   `HEAD`).
2. `PATCH /applications/<uuid>` with `{"git_commit_sha": "<sha>"}`, so Coolify
   builds exactly that commit and not whatever main is at build time.
3. `POST /deploy {"uuid": …, "force": false}`, then poll `GET /deployments/<id>`
   every 10 s. `finished` exits 0. Any other terminal status PATCHes the previous `git_commit_sha` back (so a later UI
   Redeploy doesn't ship the failed commit) and exits 1. The job's
   `timeout-minutes` bounds the wait.
4. When it finishes, it fails if the deployment's recorded `commit` doesn't
   match the requested sha. Build logs are never printed (D6).

It keeps giftstack's safety properties: the token goes to curl through a 0600
header file, never through argv. It uses `--resolve coolify.tailb5b427.ts.net:443:100.104.173.27`,
so TLS still checks the real hostname with MagicDNS off. On a tailnet laptop
the same script deploys by hand (`COOLIFY_TOKEN=… scripts/coolify-deploy <uuid> <sha>`).
Giftstack's unix-socket branch (only for breakwater) is dropped.

### Tests

`test/scripts/coolifyDeploy.test.js` runs the script against a stub `curl`. The
script is also checked with `shellcheck`, and the workflow with `actionlint`. There is one end-to-end check: the first push to main after landing
must produce a green run, and production must report the pushed sha. That push
is the control room's; I'll describe what to look at.

## Manual setup (user, once, before the first push)

No step asks for a secret in chat. Each value goes straight into GitHub's web UI.

1. **Tailscale trust credential** (done 2026-12-12 through the API, and both
   `TS_*` secrets set): <https://login.tailscale.com/admin/settings/oauth>
   → *Trust credentials* → add a credential of type **OpenID Connect**, issuer
   **GitHub** (`https://token.actions.githubusercontent.com`).
   - Subject: `repo:nschmoller@629616/racegoal@1346583428:ref:refs/heads/main`.
     This repo signs with GitHub's immutable subject. I read the prefix from
     `gh api repos/nschmoller/racegoal/actions/oidc/customization/sub`.
   - Tags: `tag:ci`. Scope: `auth_keys` (write).
   - Save, and keep the page open: it shows **Client ID** and **Audience**.
2. **GitHub repo secrets**: <https://github.com/nschmoller/racegoal/settings/secrets/actions>
   → *New repository secret*, three times:
   - `TS_OAUTH_CLIENT_ID` = the Client ID from step 1
   - `TS_AUDIENCE` = the Audience from step 1
   - `COOLIFY_TOKEN`: a Coolify API token with the **read**, **write** and **deploy**
     abilities (Coolify → *Keys & Tokens* → *API tokens*). Preferably a new one
     named `racegoal-gha`, so it can be revoked without touching your
     `coolify-token`.
3. Check, names only: `gh secret list -R nschmoller/racegoal` lists all three.

There is no runner-group step: the job runs on GitHub-hosted runners (see D1).

## Decisions

**D1. GitHub-hosted runner instead of `[self-hosted, breakwater-deploy]`** (user's
choice, 2026-12-11).
- Issue: the brief asked for the breakwater deploy runner, to be allowed through a
  runner group. But breakwater's runners are registered **per repo** (infra
  `group_vars/breakwater.yml` `github_runner_slots`), not through runner groups.
  racegoal would need a new slot, a playbook run, and the nschmoller registration
  PAT extended to cover the repo. GitHub also advises against self-hosted runners
  on public repos, because a fork PR can add a workflow that targets them.
- Options: (a) new `rg-deploy` breakwater slot; (b) `ubuntu-latest` +
  `tailscale/github-action` over OIDC.
- Decision: (b). Public repos get unlimited free hosted minutes, and the
  minutes are why the other repos moved to breakwater. `tag:ci` already reaches
  `coolify:443`, and no infra change is needed.
- Reversible: yes. Add the slot, switch `runs-on`, and swap the action for giftstack's
  `bin/ci-tailnet-up`.

**D2. Run `npm run check` before deploying** (user's choice). A red main never deploys. A
`sha` dispatch (rollback) skips the tests, since that commit was already deployed or tested.
Reversible: yes.

**D3. Pin `git_commit_sha` to the pushed commit instead of deploying `HEAD`.**
- Options: (a) `POST /deploy` and let Coolify build whatever main is when the
  build starts; (b) PATCH `git_commit_sha` = pushed sha first.
- Decision: (b). The brief asks for "the pushed sha". The run
  then reports on the commit it tested, and a dispatch can roll back.
  Cost: `git_commit_sha` stays pinned to the last deployed commit instead of
  `HEAD`, so a manual Redeploy in the Coolify UI redeploys that commit, not
  newer main. That is what you want for "Redeploy".
- Checked in Coolify 4.7.6's source: the deploy API falls back to the app's
  `git_commit_sha` and checks out that commit. Not yet run on this instance; the
  script fails if the deployed `commit` differs.
- Reversible: yes. PATCH `git_commit_sha` back to `HEAD`.

**D4. Hardcode the app uuid and harbor's tailnet IP in the workflow, not in repo
variables.** They become public in this repo. Neither is a secret: both work only
on the tailnet with a token, and the Coolify hostname is already public in
`CLAUDE.md`. Keeping them hardcoded saves you a setup step. Reversible: yes.

**D5. Coolify `force: false`.** This matches giftstack. Docker layer cache is
used, and `npm ci` reruns only when the lockfile changes. Reversible: yes.

**D6. Don't print Coolify's build log in the run** (changed during
implementation; the approved design printed the last 30 lines, as giftstack does).
racegoal is public, so its Actions logs are too, and build output can contain
configuration. The run names the deployment; the log is read in Coolify.
Reversible: yes.

**D7. A dispatched `sha` must be on main.** GitHub serves commits from forks
through the parent repo, so a bare sha could name code that was never merged.
The job resolves it (short or full) and checks it is an ancestor of `main`.
Reversible: yes.

**D8. When status polling keeps failing, leave the new pin in place.** One failed
poll is retried; after six in a row the run fails without restoring the previous
commit, because the deployment may still succeed. Reversible: yes.

## Plan

1. `scripts/coolify-deploy` (executable): adapted as described, `bash -n` + shellcheck.
2. `.github/workflows/deploy.yml` as above, with SHA-pinned actions: checkout
   `3d3c42e5…` (v7.0.1), setup-node `24997072…` (v6), tailscale `064b1055…`
   (v4.4.0). Check with actionlint if it's available, else a YAML parse.
3. `README.md`: a short "Deploys" section covering the trigger, rollback via
   dispatch with `sha`, and the manual by-hand command.
4. `npm run check` under the `ci` slot (unchanged app code, but it's the gate).
5. Review + decision log → ready-to-merge.
6. After the control room pushes main: watch the first run
   (`gh run watch -R nschmoller/racegoal`), then check prod serves the new commit.
   This needs the manual setup done first, or the deploy job fails at the
   tailscale step. The run then goes red and stays harmless.
