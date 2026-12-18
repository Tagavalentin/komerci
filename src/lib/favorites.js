import { useCallback, useEffect, useState } from 'react';
import { api } from '@/api/client';
import { useAuth } from '@/lib/AuthContext';

const STORAGE_KEY = 'marketlocal.favorites.v1';
const CHANGE_EVENT = 'marketlocal:favorites-changed';

function readFavorites() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function writeFavorites(ids) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch (error) {
    /* stockage local indisponible : les favoris restent en mémoire */
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

// Favoris : localStorage comme cache immédiat + entité `Favorite` côté serveur
// quand l'utilisateur est connecté (sync multi-appareils, RLS ownOrAdmin).
export function useFavorites() {
  const { user, isAuthenticated } = useAuth();
  const [favorites, setFavorites] = useState(readFavorites);
  // product_id -> id d'enregistrement serveur (pour les suppressions)
  const [serverMap, setServerMap] = useState({});

  useEffect(() => {
    const sync = () => setFavorites(readFavorites());
    window.addEventListener(CHANGE_EVENT, sync);
    return () => window.removeEventListener(CHANGE_EVENT, sync);
  }, []);

  // Charge les favoris serveur à la connexion et fusionne avec le cache local.
  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      setServerMap({});
      return undefined;
    }
    let cancelled = false;
    api.entities.Favorite.list({ limit: 500 }).then((page) => {
      if (cancelled) return;
      const map = {};
      (page.items || []).forEach((record) => {
        if (record.product_id) map[record.product_id] = record.id;
      });
      setServerMap(map);

      const local = readFavorites();
      const serverIds = Object.keys(map);
      const merged = [...new Set([...local, ...serverIds])];
      if (merged.length !== local.length) writeFavorites(merged);

      // Pousse vers le serveur les favoris locaux pas encore synchronisés.
      local
        .filter((id) => !map[id])
        .forEach((productId) => {
          api.entities.Favorite.create({ product_id: productId })
            .then((record) => {
              if (!cancelled) setServerMap((prev) => ({ ...prev, [productId]: record.id }));
            })
            .catch(() => {});
        });
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.id, isAuthenticated]);

  const toggleFavorite = useCallback(
    (productId) => {
      const current = readFavorites();
      const adding = !current.includes(productId);
      writeFavorites(
        adding ? [...current, productId] : current.filter((id) => id !== productId),
      );

      if (!isAuthenticated) return;

      if (adding) {
        api.entities.Favorite.create({ product_id: productId })
          .then((record) => setServerMap((prev) => ({ ...prev, [productId]: record.id })))
          .catch(() => {});
        return;
      }

      const recordId = serverMap[productId];
      if (recordId) {
        api.entities.Favorite.delete(recordId)
          .then(() =>
            setServerMap((prev) => {
              const next = { ...prev };
              delete next[productId];
              return next;
            }),
          )
          .catch(() => {});
        return;
      }
      // Le mapping n'est pas encore chargé : on retrouve l'enregistrement puis on le supprime.
      api.entities.Favorite.filter({ product_id: productId }, { limit: 1 })
        .then((page) => {
          const record = page.items?.[0];
          if (record) return api.entities.Favorite.delete(record.id);
        })
        .catch(() => {});
    },
    [isAuthenticated, serverMap],
  );

  return {
    favorites,
    toggleFavorite,
    isFavorite: (productId) => favorites.includes(productId),
  };
}
