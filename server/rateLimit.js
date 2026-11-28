// Limiteur de débit en mémoire, par instance du serveur.
// Suffisant pour un déploiement mono-processus ; à remplacer par un store
// partagé (Redis…) si le serveur passe en multi-instance.

const buckets = new Map(); // clé -> { count, reset }

function sweep(now) {
  if (buckets.size < 5000) return;
  for (const [key, bucket] of buckets) {
    if (bucket.reset <= now) buckets.delete(key);
  }
}

// key(req) permet de limiter par utilisateur plutôt que par IP.
// NB : avec `trust proxy`, req.ip vient du header X-Forwarded-For —
// un client peut le falsifier en se connectant directement au serveur.
export function rateLimit({ windowMs, max, key = (req) => req.ip }) {
  return (req, res, next) => {
    const now = Date.now();
    sweep(now);
    const id = key(req) || 'anonymous';
    let bucket = buckets.get(id);
    if (!bucket || bucket.reset <= now) {
      bucket = { count: 0, reset: now + windowMs };
      buckets.set(id, bucket);
    }
    bucket.count += 1;
    if (bucket.count > max) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((bucket.reset - now) / 1000))));
      return res.status(429).json({ error: 'Trop de tentatives, réessayez plus tard' });
    }
    next();
  };
}
