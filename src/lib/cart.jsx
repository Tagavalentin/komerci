import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { variantEffective } from '@/lib/productVariants';

const STORAGE_KEY = 'marketlocal.cart.v1';

const CartContext = createContext(null);

function readStoredCart() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function maxQuantityOf(stock) {
  const value = Number(stock) || 0;
  return value > 0 ? value : 1;
}

// Identité d'une ligne : produit + variante éventuelle.
export function cartKey(productId, variante) {
  return variante ? `${productId}|${variante}` : productId;
}

export function CartProvider({ children }) {
  const [items, setItems] = useState(readStoredCart);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch (error) {
      /* stockage local indisponible : le panier reste en mémoire */
    }
  }, [items]);

  const addItem = useCallback((product, variante = null) => {
    const eff = variantEffective(product, variante);
    const cle = cartKey(product.id, eff.variante || null);
    setItems((prev) => {
      const existing = prev.find((item) => (item.cle || item.product_id) === cle);
      if (existing) {
        const limit = maxQuantityOf(eff.stock);
        return prev.map((item) =>
          (item.cle || item.product_id) === cle
            ? { ...item, quantite: Math.min(item.quantite + 1, limit) }
            : item,
        );
      }
      return [
        ...prev,
        {
          cle,
          product_id: product.id,
          variante: eff.variante || '',
          nom: product.nom,
          prix: eff.prix,
          image: product.image || '',
          vendeur_nom: product.vendeur_nom || '',
          stock: Number(eff.stock) || 0,
          quantite: 1,
        },
      ];
    });
  }, []);

  const setQuantite = useCallback((cle, quantite) => {
    setItems((prev) =>
      prev.map((item) =>
        (item.cle || item.product_id) === cle
          ? { ...item, quantite: Math.max(1, Math.min(Number(quantite) || 1, maxQuantityOf(item.stock))) }
          : item,
      ),
    );
  }, []);

  const removeItem = useCallback((cle) => {
    setItems((prev) => prev.filter((item) => (item.cle || item.product_id) !== cle));
  }, []);

  const clearCart = useCallback(() => setItems([]), []);

  // Import d'un panier partagé : fusionne avec le panier existant.
  // entries: [{ product, variante, quantite }] — prix/stock relus depuis l'API.
  const importItems = useCallback((entries) => {
    setItems((prev) => {
      const next = [...prev];
      for (const entry of entries) {
        const product = entry?.product;
        if (!product?.id) continue;
        const eff = variantEffective(product, entry.variante || null);
        const cle = cartKey(product.id, eff.variante || null);
        const quantite = Math.max(
          1,
          Math.min(Number(entry.quantite) || 1, maxQuantityOf(eff.stock)),
        );
        const index = next.findIndex((item) => (item.cle || item.product_id) === cle);
        if (index >= 0) {
          const merged = Math.min(next[index].quantite + quantite, maxQuantityOf(eff.stock));
          next[index] = { ...next[index], quantite: merged, prix: eff.prix, stock: Number(eff.stock) || 0 };
        } else {
          next.push({
            cle,
            product_id: product.id,
            variante: eff.variante || '',
            nom: product.nom,
            prix: eff.prix,
            image: product.image || '',
            vendeur_nom: product.vendeur_nom || '',
            stock: Number(eff.stock) || 0,
            quantite,
          });
        }
      }
      return next;
    });
  }, []);

  const value = useMemo(() => {
    const count = items.reduce((sum, item) => sum + item.quantite, 0);
    const subtotal = items.reduce((sum, item) => sum + item.prix * item.quantite, 0);
    const vendors = new Set(items.map((item) => item.vendeur_nom || 'Boutique locale')).size;
    return { items, addItem, setQuantite, removeItem, clearCart, importItems, count, subtotal, vendors };
  }, [items, addItem, setQuantite, removeItem, clearCart, importItems]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error('useCart doit être utilisé dans un CartProvider');
  return context;
}
