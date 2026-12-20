// @ts-nocheck
import React, { useEffect, useMemo, useState } from 'react';
import { Search, ShoppingBasket, TrendingUp } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '@/api/client';
import { useCart } from '@/lib/cart';
import { formatPrice } from '@/lib/format';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import ProductCard from '@/components/client/ProductCard';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 48;
const POPULAR_FETCH = 200;

const SORT_OPTIONS = [
  { value: 'recent', label: 'Plus récents' },
  { value: 'price_asc', label: 'Prix croissant' },
  { value: 'price_desc', label: 'Prix décroissant' },
  { value: 'popular', label: 'Mieux notés' },
];

const regex = (term) => ({ $regex: term, $options: 'i' });

export default function Marche() {
  const { count, subtotal } = useCart();
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [query, setQuery] = useState('');
  const [categorie, setCategorie] = useState('all');
  const [vendeur, setVendeur] = useState('all');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sort, setSort] = useState('recent');
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ratings, setRatings] = useState({});

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.entities.Product.list({ distinct: 'category_nom' }),
      api.entities.Product.list({ distinct: 'vendeur_nom' }),
    ]).then(([catResult, vendorResult]) => {
      if (cancelled) return;
      setCategories((catResult.items || []).filter(Boolean));
      setVendors((vendorResult.items || []).filter(Boolean));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Suggestions de recherche : noms de produits + catégories correspondants.
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setSuggestions([]);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      Promise.all([
        api.entities.Product.filter({ nom: regex(term) }, { limit: 6 }),
        Promise.resolve(categories.filter((c) => c.toLowerCase().includes(term.toLowerCase()))),
      ]).then(([productPage, catMatches]) => {
        if (cancelled) return;
        const names = [...new Set((productPage.items || []).map((p) => p.nom).filter(Boolean))];
        setSuggestions([...names.slice(0, 5), ...catMatches.slice(0, 3)]);
      }).catch(() => {});
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, categories]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      const filter = {};
      const search = query.trim();
      if (search) {
        filter.$or = [{ nom: regex(search) }, { description: regex(search) }];
      }
      if (categorie !== 'all') filter.category_nom = categorie;
      if (vendeur !== 'all') filter.vendeur_nom = vendeur;
      const prix = {};
      if (minPrice !== '' && !Number.isNaN(Number(minPrice))) prix.$gte = Number(minPrice);
      if (maxPrice !== '' && !Number.isNaN(Number(maxPrice))) prix.$lte = Number(maxPrice);
      if (Object.keys(prix).length) filter.prix = prix;

      const sortMap = {
        recent: '-created_date',
        price_asc: 'prix',
        price_desc: '-prix',
        // Le tri "mieux notés" se fait côté client après calcul des notes :
        // on récupère un lot plus large pour avoir de quoi classer.
        popular: '-created_date',
      };
      api.entities.Product
        .filter(filter, {
          sort: sortMap[sort] || '-created_date',
          limit: sort === 'popular' ? POPULAR_FETCH : PAGE_SIZE,
        })
        .then((page) => {
          if (!cancelled) setItems(page.items || []);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, categorie, vendeur, minPrice, maxPrice, sort]);

  useEffect(() => {
    const ids = items.map((product) => product.id);
    if (!ids.length) {
      setRatings({});
      return undefined;
    }
    let cancelled = false;
    api.entities.ProductReview
      .filter({ product_id: { $in: ids } }, { limit: 1000 })
      .then((page) => {
        if (cancelled) return;
        const map = {};
        (page.items || []).forEach((review) => {
          const current = map[review.product_id] || { somme: 0, count: 0 };
          map[review.product_id] = {
            somme: current.somme + (Number(review.note) || 0),
            count: current.count + 1,
          };
        });
        setRatings(map);
      });
    return () => {
      cancelled = true;
    };
  }, [items]);

  const displayed = useMemo(() => {
    if (sort !== 'popular') return items;
    const avg = (id) => {
      const r = ratings[id];
      return r && r.count ? r.somme / r.count : 0;
    };
    return [...items]
      .sort((a, b) => avg(b.id) - avg(a.id) || (Number(b.prix) || 0) - (Number(a.prix) || 0))
      .slice(0, PAGE_SIZE);
  }, [items, ratings, sort]);

  const pickSuggestion = (value) => {
    setQuery(value);
    setShowSuggestions(false);
  };

  const hasActiveFilters =
    query.trim() !== '' ||
    categorie !== 'all' ||
    vendeur !== 'all' ||
    minPrice !== '' ||
    maxPrice !== '' ||
    sort !== 'recent';

  const resetFilters = () => {
    setQuery('');
    setCategorie('all');
    setVendeur('all');
    setMinPrice('');
    setMaxPrice('');
    setSort('recent');
  };

  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
            Le marché
          </p>
          <h1 className="font-heading text-3xl leading-tight sm:text-4xl">
            Les produits de votre quartier
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Ajoutez plusieurs articles au panier — d'une ou de plusieurs boutiques — puis validez
            une seule fois.
          </p>
        </div>

        {count > 0 && (
          <Button asChild className="shrink-0 rounded-full">
            <Link to="/panier">
              <ShoppingBasket className="h-4 w-4" />
              Voir le panier · {formatPrice(subtotal)}
            </Link>
          </Button>
        )}
      </div>

      <div className="mt-6 flex flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setShowSuggestions(false);
              }}
              placeholder="Rechercher un produit, une boutique..."
              className="rounded-full pl-9"
            />
            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full z-20 mt-2 overflow-hidden rounded-2xl border border-border bg-card shadow-lg">
                {suggestions.map((value) => (
                  <button
                    key={value}
                    type="button"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      pickSuggestion(value);
                    }}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-foreground transition-colors hover:bg-secondary"
                  >
                    <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{value}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="sm:w-52">
              <TrendingUp className="mr-2 h-4 w-4 text-muted-foreground" />
              <SelectValue placeholder="Trier par" />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Prix
            </span>
            <Input
              type="number"
              min="0"
              value={minPrice}
              onChange={(event) => setMinPrice(event.target.value)}
              placeholder="Min"
              className="h-7 w-20 border-0 px-1 text-xs shadow-none focus-visible:ring-0"
            />
            <span className="text-xs text-muted-foreground">–</span>
            <Input
              type="number"
              min="0"
              value={maxPrice}
              onChange={(event) => setMaxPrice(event.target.value)}
              placeholder="Max"
              className="h-7 w-20 border-0 px-1 text-xs shadow-none focus-visible:ring-0"
            />
            <span className="text-[11px] text-muted-foreground">FCFA</span>
          </div>

          {vendors.length > 1 && (
            <Select value={vendeur} onValueChange={setVendeur}>
              <SelectTrigger className="h-9 w-44 rounded-full text-xs">
                <SelectValue placeholder="Toutes les boutiques" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Toutes les boutiques</SelectItem>
                {vendors.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="rounded-full border border-dashed border-border px-3.5 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
            >
              Réinitialiser
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCategorie('all')}
            className={cn(
              'rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors',
              categorie === 'all'
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-muted-foreground hover:text-foreground',
            )}
          >
            Toutes
          </button>
          {categories.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setCategorie(value)}
              className={cn(
                'rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors',
                categorie === value
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              {value}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="h-72 w-full rounded-2xl" />
          ))}
        </div>
      ) : displayed.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-border bg-card px-5 py-16 text-center">
          <p className="font-heading text-xl">Aucun produit ne correspond</p>
          <p className="mx-auto mt-2 max-w-sm text-sm text-muted-foreground">
            Essayez un autre mot-clé, élargissez la fourchette de prix ou réinitialisez les filtres.
          </p>
          {hasActiveFilters && (
            <Button variant="outline" className="mt-4 rounded-full" onClick={resetFilters}>
              Réinitialiser les filtres
            </Button>
          )}
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {displayed.map((product) => (
            <ProductCard key={product.id} product={product} rating={ratings[product.id]} />
          ))}
        </div>
      )}
    </div>
  );
}
