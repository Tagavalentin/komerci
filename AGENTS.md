# AGENTS.md

## Project Context

This is a self-hosted application repository (no third-party backend platform).
Treat it as user-owned application code, keep changes focused on the user's
request, and preserve existing project conventions.

Start with `README.md` for local setup, environment variables, and workflow.

## Key Files

- `src/`: frontend application source (React + Vite).
- `src/api/client.js`: frontend API client (`import { api } from '@/api/client'`).
- `server/`: Express + MySQL backend (auth JWT, entités, fonctions, uploads).
- `vite.config.js`: Vite config with `/api` proxy → `http://localhost:3001`.
- `.env.local`: local-only environment values; never commit secrets.

## Working Notes

- **Backend local** : Express + MySQL dans `server/` (voir README). Le frontend consomme l'API via `src/api/client.js` qui expose la surface `api` (`api.entities`, `api.auth`, `api.functions`, `api.integrations`, `api.app`).
- **Dev** : 3 processus — MySQL, `cd server && npm run dev` (API :3001), `npm run dev` (Vite, proxy `/api` → :3001). Ne jamais lancer le frontend seul sans l'API : toutes les données passeront par `/api`. Attention : `node --watch` redémarre en boucle si des fichiers de `server/node_modules` bougent — utiliser `node index.js` dans ce cas.
- **Auth** : JWT dans `localStorage('token')` ; les routes `/api/apps/:appId/auth/*` et `/api/apps/public/login-info/*` sont conservées pour compatibilité avec `src/lib/authMfaFlow.js` (MFA non implémentée, `mfa_policy: 'none'`).
- **Emails** : `server/mailer.js` logue en console ; brancher SMTP ici pour l'activer.
- **Uploads** : `POST /api/upload` (multer) → `server/uploads`, servi sous `/api/uploads`.
- **Entités** : stockées en JSON dans la table `records` ; les règles d'accès sont dans `server/entities.js` (`ENTITIES`).
- **Config** : `server/.env` (gitignoré) — voir `server/.env.example`.
- Run the relevant checks from `package.json` before finishing code changes (`lint`, `typecheck`, `build`).
