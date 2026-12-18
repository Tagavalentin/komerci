import crypto from 'crypto';
import {
  getRecord, createRecord, updateRecord, deleteRecord,
  findRecords,
} from './entities.js';
import { query } from './db.js';
import { sendOrderStatusEmail } from './orderEmails.js';

const MAX_LINES = 40;
const MAX_QTY = 99;
const MAX_ORDERS = 10;

function jsonError(res, status, message) {
  return res.status(status).json({ error: message });
}

async function getUserOr401(req, res) {
  if (!req.user) {
    jsonError(res, 401, 'Connectez-vous pour finaliser votre commande');
    return null;
  }
  return req.user;
}

// ---------------------------------------------------------------------------
// Stock : ajustements atomiques dans le JSON `data` — le WHERE garantit qu'on
// ne décrémente jamais sous zéro, même en cas de checkouts concurrents.
// ---------------------------------------------------------------------------
const STOCK_EXPR = `CAST(JSON_UNQUOTE(JSON_EXTRACT(data, '$.stock')) AS SIGNED)`;

// delta > 0 : réappro ; delta < 0 : décrément avec plancher minRequired.
async function adjustStock(productId, delta, minRequired = null) {
  const guard = minRequired === null ? '' : ` AND ${STOCK_EXPR} >= ?`;
  const params = minRequired === null
    ? [delta, productId]
    : [delta, productId, minRequired];
  const result = await query(
    `UPDATE records
     SET data = JSON_SET(data, '$.stock', COALESCE(${STOCK_EXPR}, 0) + ?)
     WHERE entity = 'Product' AND id = ?${guard}`,
    params,
  );
  return Number(result?.affectedRows || 0) > 0;
}

const decrementStock = (productId, qty) => adjustStock(productId, -qty, qty);
const restockProduct = (productId, qty) => adjustStock(productId, qty);

// Variante avec stock propre : ajustement atomique sur $.variantes[i].stock.
async function adjustVariantStock(productId, variantNom, delta, minRequired = null) {
  const product = await getRecord('Product', productId);
  const variants = Array.isArray(product?.variantes) ? product.variantes : [];
  const index = variants.findIndex(
    (v) => String(v?.nom || '').trim() === variantNom,
  );
  if (index < 0) return false;
  const path = `$.variantes[${index}].stock`;
  const expr = `CAST(JSON_UNQUOTE(JSON_EXTRACT(data, '${path}')) AS SIGNED)`;
  const guard = minRequired === null ? '' : ` AND ${expr} >= ?`;
  const params = minRequired === null
    ? [path, delta, productId]
    : [path, delta, productId, minRequired];
  const result = await query(
    `UPDATE records
     SET data = JSON_SET(data, ?, COALESCE(${expr}, 0) + ?)
     WHERE entity = 'Product' AND id = ?${guard}`,
    params,
  );
  return Number(result?.affectedRows || 0) > 0;
}

const decrementVariantStock = (productId, variantNom, qty) =>
  adjustVariantStock(productId, variantNom, -qty, qty);
const restockVariant = (productId, variantNom, qty) =>
  adjustVariantStock(productId, variantNom, qty);

// Retrouve la variante déclarée sur le produit et calcule prix/stock effectifs.
function resolveVariant(product, varianteNom) {
  const variants = Array.isArray(product?.variantes) ? product.variantes : [];
  if (!varianteNom) return { variante: '', prix: Number(product?.prix) || 0, stock: Number(product?.stock) || 0, ownStock: false };
  if (variants.length === 0) {
    // Produit sans variantes : on ignore le nom envoyé par le panier.
    return { variante: '', prix: Number(product?.prix) || 0, stock: Number(product?.stock) || 0, ownStock: false };
  }
  const found = variants.find((v) => String(v?.nom || '').trim() === varianteNom);
  if (!found) return null;
  const hasOwnPrix = found.prix !== null && found.prix !== undefined && found.prix !== '';
  const hasOwnStock = found.stock !== null && found.stock !== undefined && found.stock !== '';
  return {
    variante: String(found.nom || '').trim(),
    prix: hasOwnPrix ? Number(found.prix) : Number(product?.prix) || 0,
    stock: hasOwnStock ? Number(found.stock) : Number(product?.stock) || 0,
    ownStock: hasOwnStock,
  };
}

// Réappro un article de commande : stock propre de la variante si elle en a
// un, sinon stock global du produit.
async function restockOrderItem(productId, varianteNom, qty) {
  if (varianteNom) {
    const product = await getRecord('Product', productId).catch(() => null);
    const variants = Array.isArray(product?.variantes) ? product.variantes : [];
    const variant = variants.find((v) => String(v?.nom || '').trim() === varianteNom);
    const ownStock = variant && variant.stock !== null && variant.stock !== undefined && variant.stock !== '';
    if (ownStock) {
      const ok = await restockVariant(productId, varianteNom, qty).catch(() => false);
      if (ok) return;
    }
  }
  await restockProduct(productId, qty);
}

// ---------------------------------------------------------------------------
// checkoutCart : crée une commande par vendeur, réserve le stock.
// ---------------------------------------------------------------------------
export async function checkoutCart(req, res) {
  try {
    const user = await getUserOr401(req, res);
    if (!user) return;

    const body = req.body || {};
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) return jsonError(res, 400, 'Votre panier est vide');
    if (rawItems.length > MAX_LINES) return jsonError(res, 400, 'Trop d’articles différents dans le panier');

    const adresse = String(body.adresse || '').trim();
    const telephone = String(body.telephone || '').trim();
    const nom = String(body.nom || '').trim() || user.full_name || user.email || 'Client';
    const notes = String(body.notes || '').trim().slice(0, 500);

    if (adresse.length < 5) return jsonError(res, 400, 'Adresse de livraison incomplète');
    if (telephone.length < 6) return jsonError(res, 400, 'Numéro de téléphone invalide');

    // Une ligne = produit + variante éventuelle (le panier envoie `variante`).
    const wanted = new Map(); // cle `${productId}::${variante}` -> {produitId, variante, quantite}
    for (const line of rawItems) {
      const produitId = typeof line?.product_id === 'string' ? line.product_id : '';
      const quantite = Math.floor(Number(line?.quantite));
      const variante = String(line?.variante || '').trim().slice(0, 60);
      if (!produitId) return jsonError(res, 400, 'Article invalide dans le panier');
      if (!Number.isFinite(quantite) || quantite < 1) return jsonError(res, 400, 'Quantité invalide dans le panier');
      if (quantite > MAX_QTY) return jsonError(res, 400, 'Quantité trop élevée pour un article');
      const cle = `${produitId}::${variante}`;
      const current = wanted.get(cle) || { produitId, variante, quantite: 0 };
      current.quantite += quantite;
      wanted.set(cle, current);
    }

    const ids = [...new Set([...wanted.values()].map((w) => w.produitId))];
    const products = await findRecords('Product', { id: { $in: ids } });
    const byId = new Map(products.map((p) => [p.id, p]));

    // Résout prix/stock effectifs (variante éventuelle) et vérifie le stock.
    const resolved = [];
    for (const w of wanted.values()) {
      const product = byId.get(w.produitId);
      if (!product) return jsonError(res, 409, 'Un article du panier n’est plus disponible.');
      const v = resolveVariant(product, w.variante);
      if (!v) {
        return jsonError(res, 400, `Variante « ${w.variante} » introuvable pour « ${product.nom} ».`);
      }
      if (v.stock < w.quantite) {
        const label = v.variante ? `« ${product.nom} » (${v.variante})` : `« ${product.nom} »`;
        return jsonError(res, 409, `Stock insuffisant pour ${label} : il en reste ${v.stock}.`);
      }
      resolved.push({ ...w, product, variante: v.variante, prix: v.prix, ownStock: v.ownStock });
    }

    const groups = new Map();
    for (const line of resolved) {
      const product = line.product;
      const key = product.created_by_id || product.vendeur_nom || 'boutique';
      if (!groups.has(key)) {
        groups.set(key, {
          vendorId: product.created_by_id || '',
          vendeurNom: product.vendeur_nom || 'Boutique locale',
          lines: [],
        });
      }
      groups.get(key).lines.push(line);
    }

    const suffix = String(Date.now()).slice(-6);
    const created = [];
    const createdOrders = [];
    const decremented = [];
    let index = 0;

    const cleanup = async () => {
      await Promise.allSettled(
        createdOrders.map(async (order) => {
          const items = await findRecords('OrderItem', { order_id: order.id });
          await Promise.allSettled(items.map((item) => deleteRecord('OrderItem', item.id)));
          await deleteRecord('Order', order.id).catch(() => {});
        }),
      );
      await Promise.allSettled(
        decremented.map(({ id, variante, quantite }) => restockOrderItem(id, variante, quantite)),
      );
    };

    for (const group of groups.values()) {
      index += 1;
      const total = group.lines.reduce((sum, line) => sum + line.prix * line.quantite, 0);
      const itemsCount = group.lines.reduce((sum, line) => sum + line.quantite, 0);
      const reference = groups.size > 1 ? `ML-${suffix}-${index}` : `ML-${suffix}`;

      const order = await createRecord('Order', {
        reference,
        vendor_id: group.vendorId,
        vendeur_nom: group.vendeurNom,
        client_id: user.id,
        client_nom: nom,
        client_email: user.email || '',
        client_telephone: telephone,
        adresse_livraison: adresse,
        notes,
        total,
        items_count: itemsCount,
        statut: 'en_attente',
      });
      createdOrders.push(order);

      for (const line of group.lines) {
        await createRecord('OrderItem', {
          order_id: order.id,
          vendor_id: group.vendorId,
          client_id: user.id,
          product_id: line.product.id,
          product_nom: line.product.nom,
          variante: line.variante || '',
          image: line.product.image || '',
          quantite: line.quantite,
          prix_unitaire: line.prix,
        });
      }

      created.push({ reference: order.reference, vendeur_nom: order.vendeur_nom, total, items_count: itemsCount });
    }

    // Réserve le stock de façon atomique : le UPDATE ne s'applique que si le
    // stock couvre la quantité, ce qui élimine la race entre checkouts.
    for (const line of resolved) {
      const { produitId, variante, quantite, ownStock } = line;
      let ok;
      try {
        ok = ownStock && variante
          ? await decrementVariantStock(produitId, variante, quantite)
          : await decrementStock(produitId, quantite);
      } catch (e) {
        await cleanup();
        throw e;
      }
      if (!ok) {
        const product = await getRecord('Product', produitId).catch(() => null);
        await cleanup();
        const reste = product ? (Number(product.stock) || 0) : 0;
        return jsonError(res, 409, `Stock insuffisant pour « ${product?.nom || 'un article'} » : il en reste ${reste}.`);
      }
      decremented.push({ id: produitId, variante, quantite });
    }

    res.json({
      orders: created,
      total: created.reduce((sum, order) => sum + order.total, 0),
    });
  } catch (error) {
    jsonError(res, 500, error.message);
  }
}

// ---------------------------------------------------------------------------
// FedaPay
// ---------------------------------------------------------------------------
function fedapayConfig() {
  const secret = process.env.FEDAPAY_SECRET_KEY;
  if (!secret) return null;
  const live = process.env.FEDAPAY_ENV === 'live';
  return {
    secret,
    webhookSecret: process.env.FEDAPAY_WEBHOOK_SECRET,
    base: live ? 'https://api.fedapay.com/v1' : 'https://sandbox-api.fedapay.com/v1',
    appUrl: (process.env.PUBLIC_APP_URL || '').replace(/\/+$/, ''),
  };
}

async function fedapayFetch(config, path, body) {
  const response = await fetch(`${config.base}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${config.secret}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = result.message || result.error || `FedaPay a répondu ${response.status}`;
    throw new Error(message);
  }
  return result;
}

// Commandes en attente appartenant au user, par références.
async function pendingOrdersForUser(user, references) {
  return findRecords('Order', {
    reference: { $in: references },
    client_id: user.id,
  });
}

// POST /api/functions/initiatePayment
export async function initiatePayment(req, res) {
  try {
    const config = fedapayConfig();
    if (!config) return jsonError(res, 503, 'Le paiement en ligne n’est pas encore configuré.');
    if (!config.appUrl) return jsonError(res, 503, 'L’URL publique de l’application n’est pas configurée (PUBLIC_APP_URL).');

    const user = await getUserOr401(req, res);
    if (!user) return;

    const body = req.body || {};
    const references = Array.isArray(body.references)
      ? body.references.filter((ref) => typeof ref === 'string' && ref.trim()).slice(0, MAX_ORDERS)
      : [];
    if (references.length === 0) return jsonError(res, 400, 'Commande introuvable');

    const orders = await pendingOrdersForUser(user, references);
    if (orders.length !== references.length) return jsonError(res, 404, 'Commande introuvable');
    if (orders.some((order) => order.statut !== 'en_attente')) {
      return jsonError(res, 409, 'Cette commande a déjà été traitée');
    }

    const total = orders.reduce((sum, order) => sum + (Number(order.total) || 0), 0);
    const amount = Math.round(total);
    if (!Number.isFinite(amount) || amount <= 0) return jsonError(res, 400, 'Montant de commande invalide');

    const fullName = String(user.full_name || orders[0].client_nom || user.email || 'Client').trim();
    const [firstname, ...rest] = fullName.split(/\s+/);

    const transaction = await fedapayFetch(config, '/transactions', {
      description: `Commande Komerci ${references.join(', ')}`.slice(0, 250),
      amount,
      currency: { iso: 'XOF' },
      callback_url: `${config.appUrl}/paiement/retour`,
      custom_metadata: { references, client_id: user.id },
      customer: {
        firstname: firstname || 'Client',
        lastname: rest.join(' ') || '-',
        email: user.email || orders[0].client_email || undefined,
      },
    });

    const token = await fedapayFetch(config, `/transactions/${transaction.id}/token`);
    if (!token?.url) return jsonError(res, 502, 'Lien de paiement indisponible');

    res.json({
      payment_url: token.url,
      transaction_id: transaction.id,
      references,
      total: amount,
      sandbox: process.env.FEDAPAY_ENV !== 'live',
    });
  } catch (error) {
    jsonError(res, 500, error.message);
  }
}

// POST /api/functions/simulatePayment (sandbox, cartes de test)
const SANDBOX_CARDS = {
  '4242424242424242': { issue: 'success', label: 'paiement accepté' },
  '4000000000000002': { issue: 'refusee', label: 'carte refusée' },
  '4000000000009995': { issue: 'fonds', label: 'fonds insuffisants' },
};

export async function simulatePayment(req, res) {
  try {
    // Jamais en production : ce endpoint marque les commandes « payées » sans
    // débit réel, il est réservé au sandbox de développement.
    if (process.env.FEDAPAY_ENV === 'live') {
      return jsonError(res, 403, 'Le paiement simulé est désactivé en production.');
    }
    const user = await getUserOr401(req, res);
    if (!user) return;

    const body = req.body || {};
    const references = Array.isArray(body.references)
      ? body.references.filter((ref) => typeof ref === 'string' && ref.trim()).slice(0, MAX_ORDERS)
      : [];
    if (references.length === 0) return jsonError(res, 400, 'Commande introuvable');

    const numero = String(body.numero || '').replace(/\D/g, '');
    const titulaire = String(body.titulaire || '').trim();
    const expiration = String(body.expiration || '').trim();
    const cvc = String(body.cvc || '').replace(/\D/g, '');

    if (numero.length < 12 || numero.length > 19) return jsonError(res, 400, 'Numéro de carte invalide');
    if (titulaire.length < 2) return jsonError(res, 400, 'Indiquez le nom du titulaire de la carte');
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiration)) return jsonError(res, 400, "Date d'expiration au format MM/AA");
    if (cvc.length < 3) return jsonError(res, 400, 'Cryptogramme invalide');

    const card = SANDBOX_CARDS[numero];
    if (!card) {
      return jsonError(res, 400, 'Carte de test inconnue. Utilisez 4242 4242 4242 4242 (acceptée) ou 4000 0000 0000 0002 (refusée).');
    }
    if (card.issue !== 'success') {
      return jsonError(res, 402, `Paiement refusé : ${card.label}. Aucun montant n'a été débité.`);
    }

    const orders = await pendingOrdersForUser(user, references);
    if (orders.length !== references.length) return jsonError(res, 404, 'Commande introuvable');
    if (orders.some((order) => order.statut !== 'en_attente')) {
      return jsonError(res, 409, 'Cette commande a déjà été traitée');
    }

    const transaction = `SBX-${Date.now().toString().slice(-8)}`;
    const updated = [];
    for (const order of orders) {
      const u = await updateRecord('Order', order.id, { statut: 'payee' });
      updated.push(u);
    }
    await Promise.allSettled(updated.map((order) => sendOrderStatusEmail(order, 'payee')));

    res.json({
      statut: 'payee',
      sandbox: true,
      transaction,
      last4: numero.slice(-4),
      references,
      total: updated.reduce((sum, order) => sum + (Number(order.total) || 0), 0),
    });
  } catch (error) {
    jsonError(res, 500, error.message);
  }
}

// POST /api/functions/fedapayWebhook (pas d'auth : signature HMAC)
const TOLERANCE_SECONDS = 300;

function parseSignatureHeader(header) {
  const result = { t: null, v1: [] };
  for (const part of String(header || '').split(',')) {
    const [key, value] = part.split('=', 2);
    if (key === 't' && /^\d+$/.test(value || '')) result.t = Number(value);
    if (key === 'v1' && value) result.v1.push(value);
  }
  return result;
}

function verifySignature(rawBody, header, secret) {
  const { t, v1 } = parseSignatureHeader(header);
  if (!t || v1.length === 0) return false;
  if (Math.abs(Date.now() / 1000 - t) > TOLERANCE_SECONDS) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  return v1.some((sig) => {
    if (typeof sig !== 'string' || sig.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  });
}

async function fetchTransaction(config, id) {
  const response = await fetch(`${config.base}/transactions/${id}`, {
    headers: { Authorization: `Bearer ${config.secret}` },
  });
  if (!response.ok) return null;
  return response.json().catch(() => null);
}

export async function fedapayWebhook(req, res) {
  try {
    const config = fedapayConfig();
    if (!config?.webhookSecret) return jsonError(res, 503, 'Webhook non configuré');

    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
    const signature = req.headers['x-fedapay-signature'] || '';
    if (!verifySignature(rawBody, signature, config.webhookSecret)) {
      return jsonError(res, 400, 'Signature invalide');
    }

    const event = typeof req.body === 'object' && req.body !== null
      ? req.body
      : JSON.parse(rawBody);
    if (event?.name !== 'transaction.approved') {
      return res.json({ received: true });
    }

    const transaction = event.entity || event.data || {};
    const meta = transaction.custom_metadata || {};
    const references = Array.isArray(meta.references)
      ? meta.references.filter((ref) => typeof ref === 'string' && ref.trim())
      : [];
    if (!transaction.id || references.length === 0) return res.json({ received: true });

    const fresh = await fetchTransaction(config, transaction.id);
    if (fresh?.status !== 'approved') {
      return res.json({ received: true, status: fresh?.status || 'unknown' });
    }

    const orders = await findRecords('Order', {
      reference: { $in: references },
      statut: 'en_attente',
    });

    const updated = [];
    for (const order of orders) {
      updated.push(await updateRecord('Order', order.id, {
        statut: 'payee',
        paiement_ref: String(transaction.id),
      }));
    }
    await Promise.allSettled(updated.map((order) => sendOrderStatusEmail(order, 'payee')));

    res.json({ received: true, paid: updated.length });
  } catch (error) {
    // 500 pour que FedaPay réessaie la livraison.
    jsonError(res, 500, error.message);
  }
}

// ---------------------------------------------------------------------------
// updateOrderStatus : transitions de statut vendeur/admin + restauration stock.
// ---------------------------------------------------------------------------
const TRANSITIONS = {
  en_attente: ['en_preparation', 'annulee'],
  payee: ['en_preparation', 'annulee'],
  en_preparation: ['expediee', 'annulee'],
  expediee: ['livree'],
  livree: [],
  annulee: [],
};

export async function updateOrderStatus(req, res) {
  try {
    const user = await getUserOr401(req, res);
    if (!user) return;

    const body = req.body || {};
    const { order_id: orderId, statut } = body;
    if (!orderId || !statut) return jsonError(res, 400, 'order_id et statut sont requis');
    if (!Object.prototype.hasOwnProperty.call(TRANSITIONS, statut)) {
      return jsonError(res, 400, 'Statut inconnu');
    }

    const order = await getRecord('Order', orderId);
    if (!order) return jsonError(res, 404, 'Commande introuvable');

    if (user.role !== 'admin' && order.vendor_id !== user.id) {
      return jsonError(res, 403, 'Accès refusé');
    }

    const allowed = TRANSITIONS[order.statut] || [];
    if (!allowed.includes(statut)) {
      return jsonError(res, 422, `Transition non autorisée depuis le statut « ${order.statut} »`);
    }

    const updated = await updateRecord('Order', orderId, { statut });

    if (statut === 'annulee') {
      const items = await findRecords('OrderItem', { order_id: orderId });
      await Promise.allSettled(
        items.map((item) => restockOrderItem(item.product_id, item.variante || '', Number(item.quantite) || 0)),
      );
    }

    if (!updated) return jsonError(res, 404, 'Commande introuvable');
    const email = await sendOrderStatusEmail(updated, statut);
    res.json({ order: updated, email });
  } catch (error) {
    jsonError(res, 500, error.message);
  }
}

