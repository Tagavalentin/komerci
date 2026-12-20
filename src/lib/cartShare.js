// Partage de panier par lien : le payload ne contient que
// product_id / variante / quantite — prix et stock sont relus depuis l'API
// à l'import pour éviter les données périmées ou falsifiées.

const MAX_SHARED_ITEMS = 30;

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(code) {
  let base64 = String(code).replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) base64 += '=';
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodeSharedCart(items) {
  const payload = (Array.isArray(items) ? items : [])
    .slice(0, MAX_SHARED_ITEMS)
    .map((item) => ({
      i: item.product_id,
      v: item.variante || '',
      q: Math.max(1, Math.min(Number(item.quantite) || 1, 99)),
    }))
    .filter((entry) => typeof entry.i === 'string' && entry.i);
  return toBase64Url(JSON.stringify(payload));
}

export function decodeSharedCart(code) {
  try {
    const parsed = JSON.parse(fromBase64Url(code));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry) =>
          entry &&
          typeof entry.i === 'string' &&
          entry.i.length > 0 &&
          entry.i.length <= 64,
      )
      .slice(0, MAX_SHARED_ITEMS)
      .map((entry) => ({
        product_id: entry.i,
        variante: typeof entry.v === 'string' ? entry.v.slice(0, 60) : '',
        quantite: Math.max(1, Math.min(Number(entry.q) || 1, 99)),
      }));
  } catch (error) {
    return [];
  }
}
