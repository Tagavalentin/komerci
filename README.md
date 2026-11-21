# App Project

Use this repository to run and edit the app locally, then publish changes back through App.

Any change pushed to the repo will also be reflected in the App Builder.

## Prerequisites

1. Clone the repository using the project's Git URL.
2. Navigate to the project directory.
3. Install dependencies: `npm install`.
4. Install the App CLI: `npm install -g app@latest`.
5. Install [Deno](https://docs.deno.com/runtime/getting_started/installation/) — the local App backend runs on it.

Run `app --help` (or see the [CLI reference](https://docs.app.com/developers/references/cli/commands/introduction)) for the full command surface.

## Run Locally

Three commands, from the project root:

```bash
app login   # one-time per machine
app link    # one-time per clone
app dev     # local backend + frontend together
```

Open the frontend URL that `app dev` prints (typically `http://localhost:5173`).

Notes:

- **Every fresh clone needs `app link`.** It writes `app/.app.jsonc` (the app-id pointer), which is deliberately gitignored. Your app id is in the Builder URL (`app.app.com/apps/<id>/...`); `app link --help` shows the non-interactive flags.
- **`app dev` runs the frontend for you** (via `site.serveCommand` in this repo's `app/config.jsonc`) — never run `npm run dev` yourself: alone it serves a UI with no backend behind it (`[app] Proxy not enabled`, every `/api` call fails), and alongside `app dev` the second Vite silently takes the next port and you end up looking at the wrong one.
- **The app must be published at least once for the UI to load under `app dev`.** The frontend boots by fetching app settings from the hosted app; before the first publish that fails and every page redirects to login. The local API works regardless.
- Entities, functions, and auth run locally — entity data is **in-memory only**, wiped when `app dev` restarts. Everything else (Core integrations, OAuth login) is forwarded to your deployed app. Full breakdown: [Local development overview](https://docs.app.com/developers/backend/overview/local-dev/local-development-overview).

## Frontend Only, Hosted Backend

To work on just the frontend against your app's live hosted backend:

```bash
app dev --remote
```

⚠️ In this mode writes go to your app's **production data** — plain `app dev` keeps everything local.

## Publish Your Changes

After pushing your changes to git, open the App dashboard and publish the app:

```bash
app dashboard open
```

This repo syncs to App through git, so publish from the dashboard rather than `app deploy` — a CLI deploy ships your local tree directly, bypassing the sync, and the deployed state silently diverges from the repo.

## Docs & Support

GitHub integration: [https://docs.app.com/developers/app-code/local-development/github](https://docs.app.com/developers/app-code/local-development/github)

Local development: [https://docs.app.com/developers/backend/overview/local-dev/local-development-overview](https://docs.app.com/developers/backend/overview/local-dev/local-development-overview)

Support: [https://app.app.com/support](https://app.app.com/support)
