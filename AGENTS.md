# AGENTS.md

## Project Context

This is a App app repository. Treat it as user-owned application code, keep changes focused on the user's request, and preserve existing project conventions.

Start with `README.md` for local setup, environment variables, and publish workflow.

## App References

- CLI overview: https://docs.app.com/developers/references/cli/get-started/overview.md
- Agent skills: https://docs.app.com/developers/backend/overview/skills.md

If your agent supports Agent Skills, install or update App skills before App-specific work:

```bash
npx skills add app/skills
```

## Key Files

- `src/`: frontend application source.
- `src/api/appClient.js`: frontend App SDK client.
- `vite.config.js`: Vite config and App Vite plugin setup.
- `.env.local`: local-only environment values; never commit secrets.

## Working Notes

- Use `app dev` as the default local development command when you need the local App backend. It can run the backend and frontend together.
- When docs or code mention the frontend being started automatically, that usually means the App project config includes `site.serveCommand`, for example `"serveCommand": "npm run dev"` in `app/config.jsonc`.
- Use `npm run dev` only for frontend-only work against the hosted App backend.
- Prefer the existing App CLI workflow over adding new npm scripts for App-specific tasks.
- Reuse the existing SDK client and Vite plugin patterns before adding new App integration paths.
- Run the relevant checks from `package.json` before finishing code changes.
