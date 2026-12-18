// @ts-nocheck
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Package, Store, Plus } from 'lucide-react';
import { Image } from '@/components/ui/image';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { formatPrice } from '@/lib/format';
import { useCart } from '@/lib/cart';
import { productVariants, variantEffective } from '@/lib/productVariants';
import { cn } from '@/lib/utils';
import ProductReviews from './ProductReviews';

export default function ProductDetailDialog({ product, open, onOpenChange, onStats }) {
  const { addItem } = useCart();
  const variants = productVariants(product);
  const [selected, setSelected] = useState('');

  useEffect(() => {
    if (!open) return;
    setSelected(
      variants.find((v) => variantEffective(product, v.nom).stock > 0)?.nom ||
        variants[0]?.nom ||
        '',
    );
  }, [open, product?.id]);

  const eff = variantEffective(product, selected || null);
  const soldOut = eff.stock <= 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] gap-4 overflow-y-auto sm:max-w-lg">
        <div className="flex gap-3">
          <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-secondary">
            {product.image ? (
              <Image src={product.image} alt={product.nom} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                <Package className="h-6 w-6" strokeWidth={1.5} />
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <DialogTitle className="font-heading text-xl leading-tight">{product.nom}</DialogTitle>
            <Link
              to={`/boutique/${product.created_by_id}`}
              className="inline-flex max-w-full items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <Store className="h-3 w-3 shrink-0" />
              <span className="truncate">{product.vendeur_nom || 'Boutique locale'}</span>
            </Link>
            <p className="mt-1 font-heading text-lg leading-none">{formatPrice(eff.prix)}</p>
            {variants.length > 0 && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {eff.stock} disponible{eff.stock > 1 ? 's' : ''}
                {eff.variante ? ` · ${eff.variante}` : ''}
              </p>
            )}
          </div>
        </div>

        {variants.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-muted-foreground">Options</p>
            <div className="flex flex-wrap gap-1.5">
              {variants.map((v) => {
                const vEff = variantEffective(product, v.nom);
                const active = selected === v.nom;
                const out = vEff.stock <= 0;
                return (
                  <button
                    key={v.nom}
                    type="button"
                    disabled={out}
                    onClick={() => setSelected(v.nom)}
                    className={cn(
                      'rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors',
                      active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-card text-foreground hover:bg-muted',
                      out && 'opacity-50',
                    )}
                  >
                    {v.nom}
                    {v.prix !== null && v.prix !== undefined && (
                      <span className="ml-1 opacity-70">{formatPrice(v.prix)}</span>
                    )}
                    {out && <span className="ml-1">· épuisé</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <Button
          type="button"
          className="w-full rounded-full"
          disabled={soldOut}
          onClick={() => {
            addItem(product, eff.variante || null);
            onOpenChange(false);
          }}
        >
          <Plus className="h-4 w-4" />
          {soldOut ? 'Rupture de stock' : 'Ajouter au panier'}
        </Button>

        {product.description && (
          <p className="text-sm leading-relaxed text-muted-foreground">{product.description}</p>
        )}

        <ProductReviews product={product} onStats={onStats} />
      </DialogContent>
    </Dialog>
  );
}
