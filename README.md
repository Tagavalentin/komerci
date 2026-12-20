# Komerci

Marketplace React + Vite avec backend local **Express + MySQL/MariaDB**.
Le frontend est une SPA qui consomme l'API via `src/api/client.js`, qui expose
la surface `api` (`api.entities.*`, `api.auth.*`, `api.functions.invoke`,
`api.integrations.Core.UploadPublicFile`).

## Fonctionnalités

- **Catalogue public** : navigation sans compte (recherche avancée, filtres prix/boutique, tri, comparateur, favoris en local)
- **Boutiques vendeurs** : produits, avis, fiche boutique
- **Panier** : fonctionne sans compte, import par lien de partage, codes promo
- **Paiements** : FedaPay (carte + Mobile Money Moov/TogoCom sans redirection), simulation Mobile Money en sandbox, paiement à la livraison
- **Commandes** : suivi des statuts, transporteur + n° de suivi, factures PDF
- **Espace admin** : catégories, codes promo, utilisateurs, modération

## Prérequis

1. **MySQL/MariaDB** accessible (XAMPP inclus : `C:\xampp\mysql\bin\mysqld.exe`).
2. Node.js 18+.

## Installation

```bash
npm install                 # frontend
cd server && npm install    # backend API
```

## Configuration

Copier `server/.env.example` vers `server/.env` et ajuster :

| Variable | Rôle |
|---|---|
| `DB_HOST` `DB_PORT` `DB_USER` `DB_PASSWORD` `DB_NAME` | Connexion MySQL (base créée automatiquement) |
| `JWT_SECRET` | Secret de signature des tokens (**obligatoire en production**, le serveur refuse de démarrer sinon) |
| `NODE_ENV` | `production` désactive les paiements simulés et impose un JWT_SECRET réel |
| `ADMIN_EMAILS` | Emails promus `role=admin` à l'inscription/connexion |
| `APP_URL` | URL publique du frontend (liens emails, OAuth, CORS) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | Connexion Google (optionnel) |
| `FEDAPAY_SECRET_KEY` / `FEDAPAY_WEBHOOK_SECRET` / `FEDAPAY_ENV` / `PUBLIC_APP_URL` | Paiement FedaPay (optionnel) |
| `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASS` | Emails transactionnels — `SMTP_PASS` vide = log en console |

## Lancer en dev

Trois processus :

```bash
# 1. MySQL (si XAMPP et non démarré)
C:\xampp\mysql\bin\mysqld.exe --defaults-file=C:\xampp\mysql\bin\my.ini --console

# 2. API backend (port 3001)
cd server && npm run dev        # ou : npm start

# 3. Frontend Vite (proxy /api → :3001)
npm run dev
```

Puis ouvrir l'URL affichée par Vite (http://localhost:5173 ou 5174).

## Scripts utiles

```bash
cd server
node seed-demo-products.mjs   # produits de démo (idempotent, SEED_SELLER_EMAIL pour cibler un vendeur)
node download-pinterest.mjs   # (à la racine) télécharge des images produits
```

## Structure

- `src/api/client.js` — client HTTP de l'API (`import { api } from '@/api/client'`).
- `src/lib/` — panier (`cart.jsx`), partage de panier (`cartShare.js`), favoris, comparateur, factures PDF (`invoice.js`), auth (`authMfaFlow.js`).
- `server/index.js` — routes auth, entités, fonctions, uploads, OAuth Google, rate limiting, headers de sécurité.
- `server/entities.js` — couche entités (table `records` + moteur de requête JSON + règles d'accès).
- `server/functions.js` — checkoutCart, initiatePayment, simulatePayment, payMobileMoney, updateOrderStatus, validatePromo, fedapayWebhook.
- `server/orderEmails.js` + `server/mailer.js` — emails de suivi de commande (SMTP ou console).
- `server/uploads/` — images produits (upload multipart, magic bytes vérifiés, non commitées).

## Sécurité

- Mots de passe : bcrypt(10), JWT 30 j, OTP email à l'inscription (login refusé tant que l'email n'est pas vérifié).
- Requêtes : tout paramétré (pas d'injection SQL), champs JSON assainis.
- Accès : entités avec règles par rôle (admin / vendeur propriétaire / client de la commande).
- Paiements simulés : désactivés dès `NODE_ENV=production` ou `FEDAPAY_ENV=live`.
- Uploads : extensions + MIME + magic bytes, noms aléatoires, `nosniff`.
- Tokens frontend : `localStorage` (usage SPA classique — ne pas exposer l'app à du contenu tiers).

## Vérifications

```bash
npm run lint
npm run typecheck
npm run build
```
