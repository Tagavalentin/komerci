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

// Les endpoints de paiement simulé (carte sandbox, Mobile Money) marquent les
// commandes « payées » sans débit réel : ils ne doivent jamais tourner en
// production, même si FEDAPAY_ENV est resté sur 'sandbox' par erreur.
const paymentSimulationDisabled = () =>
  process.env.FEDAPAY_ENV === 'live' || process.env.NODE_ENV === 'production';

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
// Codes promo : entité `Promo` {code, type: 'percent'|'fixed', valeur, actif,
// expire_le, limite, utilise}. Validation partagée entre validatePromo et
// checkoutCart.
// ---------------------------------------------------------------------------
const normalizeCode = (code) => String(code || '').trim().toUpperCase();

function promoDiscount(promo, total) {
  const base = Math.max(0, Number(total) || 0);
  const valeur = Number(promo.valeur) || 0;
  if (promo.type === 'percent') {
    return Math.min(Math.round((base * valeur) / 100), base);
  }
  return Math.min(Math.round(valeur), base);
}

async function resolvePromo(code, total) {
  const wanted = normalizeCode(code);
  if (!wanted) return null;
  const promos = await findRecords('Promo', {});
  const promo = promos.find((p) => normalizeCode(p.code) === wanted);
  if (!promo) throw new Error('Code promo inconnu');
  if (promo.actif === false) throw new Error('Ce code promo est désactivé');
  if (promo.expire_le && new Date(promo.expire_le).getTime() < Date.now()) {
    throw new Error('Ce code promo a expiré');
  }
  if (Number(promo.limite) > 0 && (Number(promo.utilise) || 0) >= Number(promo.limite)) {
    throw new Error('Ce code promo a atteint sa limite d’utilisation');
  }
  return { promo, discount: promoDiscount(promo, total), base: Math.max(0, Number(total) || 0) };
}

// POST /api/functions/validatePromo — aperçu de remise avant commande.
export async function validatePromo(req, res) {
  try {
    const user = await getUserOr401(req, res);
    if (!user) return;

    const body = req.body || {};
    const total = Number(body.total);
    if (!Number.isFinite(total) || total <= 0) {
      return jsonError(res, 400, 'Montant de commande invalide');
    }

    const { promo, discount, base } = await resolvePromo(body.code, total);
    res.json({
      code: promo.code,
      type: promo.type,
      valeur: Number(promo.valeur) || 0,
      discount,
      total: base - discount,
    });
  } catch (error) {
    jsonError(res, error.message === 'Code promo inconnu' ? 404 : 400, error.message);
  }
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
    const paiementALivraison = body.paiement_moyen === 'a_la_livraison';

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

    // Code promo éventuel : la remise est calculée sur le total global puis
    // répartie au prorata du total de chaque commande vendeur.
    const grandTotal = resolved.reduce(
      (sum, line) => sum + line.prix * line.quantite,
      0,
    );
    let promoResult = null;
    const promoCode = normalizeCode(body.promo_code);
    if (promoCode) {
      try {
        promoResult = await resolvePromo(promoCode, grandTotal);
      } catch (e) {
        return jsonError(res, 400, e.message);
      }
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

    const groupList = [...groups.values()];
    let allocatedDiscount = 0;
    for (const [groupIndex, group] of groupList.entries()) {
      index += 1;
      const grossTotal = group.lines.reduce((sum, line) => sum + line.prix * line.quantite, 0);
      let remise = 0;
      if (promoResult) {
        remise = Math.max(
          0,
          groupIndex === groupList.length - 1
            ? promoResult.discount - allocatedDiscount
            : Math.round((promoResult.discount * grossTotal) / grandTotal),
        );
        allocatedDiscount += remise;
      }
      const total = Math.max(0, grossTotal - remise);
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
        remise,
        promo_code: promoResult ? promoResult.promo.code : '',
        items_count: itemsCount,
        statut: 'en_attente',
        paiement_moyen: paiementALivraison ? 'a_la_livraison' : '',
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

    if (promoResult) {
      await updateRecord('Promo', promoResult.promo.id, {
        utilise: (Number(promoResult.promo.utilise) || 0) + 1,
      }).catch(() => {});
    }

    res.json({
      orders: created,
      total: created.reduce((sum, order) => sum + order.total, 0),
      remise: promoResult ? promoResult.discount : 0,
      promo_code: promoResult ? promoResult.promo.code : '',
      paiement_moyen: paiementALivraison ? 'a_la_livraison' : 'en_ligne',
    });
  } catch (error) {
    console.error('[komerci] fonction :', error); jsonError(res, 500, 'Erreur interne du serveur');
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
    if (orders.some((order) => order.paiement_moyen === 'a_la_livraison')) {
      return jsonError(res, 409, 'Cette commande se règle à la livraison.');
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
    console.error('[komerci] fonction :', error); jsonError(res, 500, 'Erreur interne du serveur');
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
    if (paymentSimulationDisabled()) {
      return jsonError(res, 403, 'Le paiement simulé est désactivé.');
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
    if (orders.some((order) => order.paiement_moyen === 'a_la_livraison')) {
      return jsonError(res, 409, 'Cette commande se règle à la livraison.');
    }

    const transaction = `SBX-${Date.now().toString().slice(-8)}`;
    const updated = [];
    for (const order of orders) {
      const u = await updateRecord('Order', order.id, {
        statut: 'payee',
        paiement_moyen: 'carte_bancaire',
        paiement_ref: transaction,
      });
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
    console.error('[komerci] fonction :', error); jsonError(res, 500, 'Erreur interne du serveur');
  }
}

// ---------------------------------------------------------------------------
// Mobile Money (sandbox) : MTN MoMo / Orange Money. Comme simulatePayment,
// aucun débit réel — tant qu'aucun agrégateur (FedaPay MoMo, MTN MoMo API…)
// n'est branché, ce flux est réservé au mode test.
// ---------------------------------------------------------------------------
const MOMO_OPERATORS = {
  // Simulation locale (aucune clé FedaPay configurée) : opérateurs de test.
  mtn: { label: 'MTN MoMo', prefixes: ['90', '92', '93', '70'] },
  orange: { label: 'Orange Money', prefixes: ['97', '98', '79'] },
  // FedaPay (Togo) : Moov et TogoCom uniquement — MTN MoMo et Orange Money
  // ne sont pas supportés par FedaPay au Togo. Les préfixes ne sont pas
  // filtrés ici : FedaPay valide le numéro auprès de l'opérateur.
  moov: { label: 'Moov Money', prefixes: [], fedapayMode: 'moov_tg' },
  togocel: { label: 'TogoCom', prefixes: [], fedapayMode: 'togocel' },
};

// Opérateurs proposés au frontend selon la configuration : avec une clé
// FedaPay, seuls les opérateurs réellement débitables sont exposés.
export function momoOperatorsPublic() {
  const live = !!process.env.FEDAPAY_SECRET_KEY;
  return Object.entries(MOMO_OPERATORS)
    .filter(([, op]) => !live || op.fedapayMode)
    .map(([value, op]) => ({ value, label: op.label }));
}

function normalizeMomoPhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('00228')) digits = digits.slice(5);
  else if (digits.startsWith('228')) digits = digits.slice(3);
  return digits;
}

// POST /api/functions/payMobileMoney
// Avec FEDAPAY_SECRET_KEY configuré : vrai débit FedaPay sans redirection
// (Moov moov_tg / TogoCom togocel au Togo), le webhook transaction.approved
// marque ensuite les commandes payées. Sans clé : simulation locale,
// désactivée en production.
export async function payMobileMoney(req, res) {
  try {
    const config = fedapayConfig();
    const chargeReelle = !!config?.secret;
    if (!chargeReelle && paymentSimulationDisabled()) {
      return jsonError(res, 503, 'Le paiement Mobile Money sera bientôt disponible.');
    }
    const user = await getUserOr401(req, res);
    if (!user) return;

    const body = req.body || {};
    const references = Array.isArray(body.references)
      ? body.references.filter((ref) => typeof ref === 'string' && ref.trim()).slice(0, MAX_ORDERS)
      : [];
    if (references.length === 0) return jsonError(res, 400, 'Commande introuvable');

    const operateur = String(body.operateur || '').trim().toLowerCase();
    const operator = MOMO_OPERATORS[operateur];
    if (!operator) return jsonError(res, 400, 'Opérateur Mobile Money invalide.');
    if (chargeReelle && !operator.fedapayMode) {
      return jsonError(res, 400, `${operator.label} n’est pas disponible via FedaPay au Togo : choisissez Moov Money ou TogoCom.`);
    }

    const telephone = normalizeMomoPhone(body.telephone);
    const prefixOk = operator.prefixes.length === 0
      || operator.prefixes.some((p) => telephone.startsWith(p));
    if (telephone.length !== 8 || !prefixOk) {
      return jsonError(res, 400, `Numéro ${operator.label} invalide : 8 chiffres attendus.`);
    }

    const orders = await pendingOrdersForUser(user, references);
    if (orders.length !== references.length) return jsonError(res, 404, 'Commande introuvable');
    if (orders.some((order) => order.statut !== 'en_attente')) {
      return jsonError(res, 409, 'Cette commande a déjà été traitée');
    }

    // --- Débit réel via FedaPay (sandbox ou live selon FEDAPAY_ENV) ---------
    if (chargeReelle) {
      if (!config.appUrl) {
        return jsonError(res, 503, 'L’URL publique de l’application n’est pas configurée (PUBLIC_APP_URL).');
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
        custom_metadata: {
          references,
          client_id: user.id,
          paiement_moyen: 'mobile_money',
          operateur: operator.label,
        },
        customer: {
          firstname: firstname || 'Client',
          lastname: rest.join(' ') || '-',
          email: user.email || orders[0].client_email || undefined,
          phone_number: { number: telephone, country: 'tg' },
        },
      });
      const tokenResult = await fedapayFetch(config, `/transactions/${transaction.id}/token`);
      const paymentToken = tokenResult?.token;
      if (!paymentToken) return jsonError(res, 502, 'Jeton de paiement FedaPay indisponible');

      const charge = await fedapayFetch(config, `/transactions/${operator.fedapayMode}`, {
        token: paymentToken,
        phone_number: { number: telephone, country: 'tg' },
      });

      // Approuvé immédiatement (rare) : on solde comme le webhook le ferait.
      if (charge?.status === 'approved') {
        const updated = [];
        for (const order of orders) {
          updated.push(await updateRecord('Order', order.id, {
            statut: 'payee',
            paiement_moyen: 'mobile_money',
            paiement_operateur: operator.label,
            paiement_ref: String(transaction.id),
          }));
        }
        await Promise.allSettled(updated.map((order) => sendOrderStatusEmail(order, 'payee')));
        return res.json({
          statut: 'payee', sandbox: false, transaction: String(transaction.id),
          operateur: operator.label, telephone, references, total: amount,
        });
      }

      // Sinon : la demande USSD part, le webhook transaction.approved soldera.
      return res.json({
        statut: 'en_cours', sandbox: false, transaction: String(transaction.id),
        operateur: operator.label, telephone, references, total: amount,
      });
    }

    // --- Simulation locale ---------------------------------------------------
    const transaction = `MOMO-${Date.now().toString().slice(-8)}`;
    const updated = [];
    for (const order of orders) {
      updated.push(await updateRecord('Order', order.id, {
        statut: 'payee',
        paiement_moyen: 'mobile_money',
        paiement_operateur: operator.label,
        paiement_ref: transaction,
      }));
    }
    await Promise.allSettled(updated.map((order) => sendOrderStatusEmail(order, 'payee')));

    res.json({
      statut: 'payee',
      sandbox: true,
      transaction,
      operateur: operator.label,
      telephone,
      references,
      total: updated.reduce((sum, order) => sum + (Number(order.total) || 0), 0),
    });
  } catch (error) {
    console.error('[komerci] fonction :', error); jsonError(res, 500, 'Erreur interne du serveur');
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
      const patch = {
        statut: 'payee',
        paiement_moyen: meta.paiement_moyen || 'en_ligne',
        paiement_ref: String(transaction.id),
      };
      if (meta.operateur) patch.paiement_operateur = meta.operateur;
      updated.push(await updateRecord('Order', order.id, patch));
    }
    await Promise.allSettled(updated.map((order) => sendOrderStatusEmail(order, 'payee')));

    res.json({ received: true, paid: updated.length });
  } catch (error) {
    // 500 pour que FedaPay réessaie la livraison.
    console.error('[komerci] fonction :', error); jsonError(res, 500, 'Erreur interne du serveur');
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

    // Infos de suivi renseignées par le vendeur au moment de l'expédition.
    const patch = { statut };
    if (statut === 'expediee') {
      const transporteur = String(body.transporteur || '').trim().slice(0, 60);
      const numeroSuivi = String(body.numero_suivi || '').trim().slice(0, 60);
      if (transporteur) patch.transporteur = transporteur;
      if (numeroSuivi) patch.numero_suivi = numeroSuivi;
      patch.expedie_le = new Date().toISOString();
    }

    const updated = await updateRecord('Order', orderId, patch);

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
    console.error('[komerci] fonction :', error); jsonError(res, 500, 'Erreur interne du serveur');
  }
}

