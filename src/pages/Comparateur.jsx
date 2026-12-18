// @ts-nocheck
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, GitCompareArrows, Package, Plus, X } from 'lucide-react';
import { api } from '@/api/client';
import { useCart } from '@/lib/cart';
import { useCompare } from '@/lib/compare';
import { formatPrice } from '@/lib/format';
import { Image } from '@/components/ui/image';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import StarRating from '@/components/reviews/StarRating';

function ratingOf(map, id) {
  const r = map[id];
  return r && r.count ? r.somme / r.count : 0;
}

export default function Comparateur() {
  const { compare, removeCompare, clearCompare } = useCompare();
  const { addItem } = useCart();
  const [products, setProducts] = useState([]);
  const [ratings, setRatings] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    if (!compare.length) {
      setProducts([]);
      setRatings({});
      setLoading(false);
      return undefined;
    }
    Promise.all([
      api.entities.Product.filter({ id: { $in: compare } }, { limit: compare.length }),
      api.entities.ProductReview.filter({ product_id: { $in: compare } }, { limit: 500 }),
    ])
      .then(([productPage, reviewPage]) => {
        if (cancelled) return;
        const byId = new Map((productPage.items || []).map((p) => [p.id, p]));
        // Conserve l'ordre de sélection.
        setProducts(compare.map((id) => byId.get(id)).filter(Boolean));
        const map = {};
        (reviewPage.items || []).forEach((review) => {
          const cur = map[review.product_id] || { somme: 0, count: 0 };
          map[review.product_id] = {
            somme: cur.somme + (Number(review.note) || 0),
            count: cur.count + 1,
          };
        });
        setRatings(map);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [compare]);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
            Comparaison
          </p>
          <h1 className="font-heading text-3xl leading-tight sm:text-4xl">
            Comparer les produits
          </h1>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">
            Touchez l'icône comparer sur les fiches produits du marché (4 maximum).
          </p>
        </div>
        {compare.length > 0 && (
          <Button variant="outline" className="rounded-full" onClick={clearCompare}>
            Tout effacer
          </Button>
        )}
      </div>

      {loading ? (
        <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: Math.max(compare.length, 2) }).map((_, i) => (
            <Skeleton key={i} className="h-96 w-full rounded-2xl" />
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-border bg-card px-5 py-16 text-center">
          <GitCompareArrows className="mx-auto h-8 w-8 text-muted-foreground" strokeWidth={1.5} />
          <p className="mt-3 font-heading text-xl">Aucun produit à comparer</p>
          <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
            Ajoutez des produits depuis le marché pour les comparer côte à côte.
          </p>
          <Button asChild className="mt-5 rounded-full">
            <Link to="/espace-client">Parcourir le marché</Link>
          </Button>
        </div>
      ) : (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[640px] border-separate border-spacing-0">
            <thead>
              <tr>
                <th className="w-32 pb-3 text-left align-bottom text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Produit
                </th>
                {products.map((product) => (
                  <th key={product.id} className="pb-3 align-bottom">
                    <div className="relative overflow-hidden rounded-2xl border border-border bg-card">
                      <button
                        type="button"
                        onClick={() => removeCompare(product.id)}
                        aria-label="Retirer de la comparaison"
                        className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-border bg-card/90"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                      <div className="aspect-square w-full bg-secondary">
                        {product.image ? (
                          <Image src={product.image} alt={product.nom} className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                            <Package className="h-6 w-6" strokeWidth={1.5} />
                          </div>
                        )}
                      </div>
                      <div className="p-3">
                        <p className="line-clamp-2 text-sm font-semibold">{product.nom}</p>
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                          {product.vendeur_nom || 'Boutique locale'}
                        </p>
                      </div>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[
                {
                  label: 'Prix',
                  render: (p) => <span className="font-heading text-base">{formatPrice(p.prix)}</span>,
                },
                {
                  label: 'Disponibilité',
                  render: (p) => {
                    const stock = Number(p.stock) || 0;
                    return (
                      <span className={stock > 0 ? 'text-foreground' : 'text-destructive'}>
                        {stock > 0 ? `${stock} en stock` : 'Rupture de stock'}
                      </span>
                    );
                  },
                },
                {
                  label: 'Catégorie',
                  render: (p) => p.category_nom || '—',
                },
                {
                  label: 'Boutique',
                  render: (p) => (
                    <Link
                      to={`/boutique/${p.created_by_id}`}
                      className="text-accent hover:underline"
                    >
                      {p.vendeur_nom || 'Boutique locale'}
                    </Link>
                  ),
                },
                {
                  label: 'Note',
                  render: (p) => {
                    const r = ratings[p.id];
                    const avg = r && r.count ? r.somme / r.count : 0;
                    return (
                      <span className="inline-flex items-center gap-1.5">
                        <StarRating value={avg} starClassName="h-3.5 w-3.5" />
                        <span className="text-xs text-muted-foreground">
                          {r?.count ? `${avg.toFixed(1)} (${r.count})` : 'Aucun avis'}
                        </span>
                      </span>
                    );
                  },
                },
                {
                  label: 'Description',
                  render: (p) => (
                    <span className="line-clamp-3 text-xs text-muted-foreground">
                      {p.description || '—'}
                    </span>
                  ),
                },
              ].map((row) => (
                <tr key={row.label}>
                  <td className="border-t border-border py-3 pr-4 align-top text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {row.label}
                  </td>
                  {products.map((p) => (
                    <td key={p.id} className="border-t border-border px-3 py-3 align-top">
                      <div className="rounded-xl border border-border bg-card px-3 py-2.5 text-sm">
                        {row.render(p)}
                      </div>
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <td className="py-3 pr-4" />
                {products.map((p) => (
                  <td key={p.id} className="px-3 py-3">
                    <Button
                      size="sm"
                      className="w-full rounded-full"
                      disabled={(Number(p.stock) || 0) <= 0}
                      onClick={() => addItem(p)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Ajouter
                    </Button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-6">
        <Link
          to="/espace-client"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Retour au marché
        </Link>
      </div>
    </div>
  );
}
