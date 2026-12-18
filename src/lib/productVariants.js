// Variantes produits : product.variantes = [{ nom, prix?, stock? }]
// prix/stock absents → on retombe sur le prix/stock du produit.

export function productVariants(product) {
  const list = Array.isArray(product?.variantes) ? product.variantes : [];
  return list
    .map((v) => ({
      nom: String(v?.nom || '').trim(),
      prix: v?.prix === null || v?.prix === undefined || v?.prix === '' ? null : Number(v.prix),
      stock: v?.stock === null || v?.stock === undefined || v?.stock === '' ? null : Number(v.stock),
    }))
    .filter((v) => v.nom);
}

export function hasVariants(product) {
  return productVariants(product).length > 0;
}

// variante : nom (string) ou null → retourne les valeurs effectives.
export function variantEffective(product, variante) {
  const variants = productVariants(product);
  const v = variante ? variants.find((x) => x.nom === variante) : null;
  return {
    variante: v?.nom || '',
    prix: Number(v?.prix ?? product?.prix) || 0,
    stock: v?.stock ?? (Number(product?.stock) || 0),
  };
}
