// @ts-nocheck
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ShoppingBasket, Loader2, CheckCircle2, ArrowRight, TicketPercent, X, Banknote, Share2 } from 'lucide-react';
import { api } from '@/api/client';
import { useAuth } from '@/lib/AuthContext';
import { useCart } from '@/lib/cart';
import { formatPrice } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import CartLine from '@/components/cart/CartLine';
import PaymentFedaPay from '@/components/client/PaymentFedaPay';
import PaymentSandbox from '@/components/client/PaymentSandbox';
import PaymentMobileMoney from '@/components/client/PaymentMobileMoney';
import { encodeSharedCart, decodeSharedCart } from '@/lib/cartShare';

export default function Panier() {
  const { user } = useAuth();
  const { items, count, subtotal, vendors, clearCart, importItems } = useCart();
  const [searchParams, setSearchParams] = useSearchParams();
  const [shareFeedback, setShareFeedback] = useState('');
  const [importNotice, setImportNotice] = useState('');
  const [form, setForm] = useState({
    nom: user?.full_name || '',
    telephone: user?.phone || '',
    adresse: '',
    notes: '',
    paiement: 'en_ligne',
  });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [payment, setPayment] = useState(null);
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState(null); // {code, discount, total}
  const [promoError, setPromoError] = useState('');
  const [promoLoading, setPromoLoading] = useState(false);

  const groups = useMemo(() => {
    const map = new Map();
    items.forEach((item) => {
      const key = item.vendeur_nom || 'Boutique locale';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item);
    });
    return Array.from(map.entries());
  }, [items]);

  const update = (field) => (event) => setForm((prev) => ({ ...prev, [field]: event.target.value }));

  // La remise dépend du contenu du panier : on l'invalide dès qu'il change.
  useEffect(() => {
    setPromo(null);
    setPromoInput('');
    setPromoError('');
  }, [subtotal]);

  // Import d'un panier partagé via ?panier=<code> : on recharge les produits
  // depuis l'API (prix/stock à jour) puis on fusionne avec le panier local.
  useEffect(() => {
    const code = searchParams.get('panier');
    if (!code) return undefined;
    const entries = decodeSharedCart(code);
    setSearchParams({}, { replace: true });
    if (entries.length === 0) {
      setImportNotice('Le lien de partage est invalide ou expiré.');
      return undefined;
    }
    let stopped = false;
    const ids = [...new Set(entries.map((entry) => entry.product_id))];
    api.entities.Product
      .filter({ id: { $in: ids } }, { limit: 60 })
      .then((page) => {
        if (stopped) return;
        const products = Array.isArray(page) ? page : page?.items || [];
        const byId = new Map(products.map((product) => [product.id, product]));
        const resolved = entries
          .map((entry) => ({ ...entry, product: byId.get(entry.product_id) }))
          .filter((entry) => entry.product);
        if (resolved.length === 0) {
          setImportNotice('Les produits de ce panier ne sont plus disponibles.');
          return;
        }
        importItems(resolved);
        setImportNotice(
          resolved.length < entries.length
            ? `${resolved.length} article${resolved.length > 1 ? 's' : ''} importé${resolved.length > 1 ? 's' : ''} (certains produits ne sont plus disponibles).`
            : `${resolved.length} article${resolved.length > 1 ? 's' : ''} importé${resolved.length > 1 ? 's' : ''} dans votre panier.`,
        );
      })
      .catch(() => {
        if (!stopped) setImportNotice("Le panier partagé n'a pas pu être chargé.");
      });
    return () => {
      stopped = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function shareCart() {
    const code = encodeSharedCart(items);
    const url = `${window.location.origin}/panier?panier=${code}`;
    try {
      await navigator.clipboard.writeText(url);
      setShareFeedback('Lien copié !');
    } catch (error) {
      window.prompt('Copiez ce lien pour partager votre panier :', url);
      setShareFeedback('Lien prêt à copier');
    }
    setTimeout(() => setShareFeedback(''), 3000);
  }

  const discountedTotal = promo ? promo.total : subtotal;

  async function applyPromo() {
    const code = promoInput.trim();
    if (!code) return;
    setPromoLoading(true);
    setPromoError('');
    try {
      const result = await api.functions.invoke('validatePromo', { code, total: subtotal });
      setPromo(result);
    } catch (e) {
      setPromo(null);
      setPromoError(e?.data?.error || e?.message || 'Code promo invalide.');
    } finally {
      setPromoLoading(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    if (form.adresse.trim().length < 5) {
      setError('Indiquez une adresse de livraison complète.');
      return;
    }
    if (form.telephone.trim().length < 6) {
      setError('Indiquez un numéro de téléphone pour vous joindre.');
      return;
    }

    setSending(true);
    try {
      const response = await api.functions.invoke('checkoutCart', {
        items: items.map((item) => ({
          product_id: item.product_id,
          quantite: item.quantite,
          variante: item.variante || undefined,
        })),
        nom: form.nom,
        telephone: form.telephone,
        adresse: form.adresse,
        notes: form.notes,
        promo_code: promo?.code || undefined,
        paiement_moyen: form.paiement === 'a_la_livraison' ? 'a_la_livraison' : undefined,
      });
      setConfirmation(response);
      clearCart();
    } catch (e) {
      setError(e?.data?.error || e?.message || "La commande n'a pas pu être envoyée.");
    } finally {
      setSending(false);
    }
  }

  if (confirmation) {
    return (
      <div className="mx-auto max-w-xl py-6 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
          <CheckCircle2 className="h-7 w-7" strokeWidth={1.7} />
        </span>
        <h1 className="mt-5 font-heading text-3xl leading-tight">
          {payment ? 'Commande payée' : 'Commande envoyée'}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {payment
            ? 'Votre paiement de test est validé : le vendeur va préparer votre commande.'
            : confirmation.orders?.length > 1
              ? `Vos articles ont été répartis en ${confirmation.orders.length} commandes, une par boutique. Chacune sera préparée par son vendeur.`
              : 'Votre commande est transmise au vendeur, qui va la préparer.'}
        </p>

        <div className="mt-6 overflow-hidden rounded-2xl border border-border bg-card text-left">
          {(confirmation.orders || []).map((order) => (
            <div
              key={order.reference}
              className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 last:border-0"
            >
              <div className="min-w-0">
                <p className="font-mono text-[11px] uppercase tracking-wide text-muted-foreground">
                  {order.reference}
                </p>
                <p className="truncate text-sm font-semibold">{order.vendeur_nom}</p>
                <p className="text-xs text-muted-foreground">
                  {order.items_count} article{order.items_count > 1 ? 's' : ''}
                </p>
              </div>
              <p className="shrink-0 font-heading text-base">{formatPrice(order.total)}</p>
            </div>
          ))}
          <div className="border-t border-border bg-secondary/40 px-4 py-3">
            {!!confirmation.remise && (
              <div className="flex items-center justify-between text-sm text-primary">
                <span>Remise ({confirmation.promo_code})</span>
                <span>-{formatPrice(confirmation.remise)}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-muted-foreground">Total</span>
              <span className="font-heading text-base">{formatPrice(confirmation.total)}</span>
            </div>
          </div>
        </div>

        {payment ? (
          <div className="mt-5 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3 text-left">
            <p className="flex items-center gap-2 text-sm font-semibold text-primary">
              <CheckCircle2 className="h-4 w-4" />
              {payment.statut === 'en_cours'
                ? 'Demande de paiement envoyée'
                : payment.sandbox ? 'Paiement accepté (sandbox)' : 'Paiement accepté'}
            </p>
            {payment.statut === 'en_cours' && (
              <p className="mt-1 text-xs text-muted-foreground">
                Confirme le paiement sur ton téléphone — ta commande sera validée automatiquement.
              </p>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              Transaction {payment.transaction}
              {payment.last4 ? ` · carte ••••${payment.last4}` : ''}
              {payment.operateur ? ` · ${payment.operateur} ${payment.telephone}` : ''}
              {' '}· {formatPrice(payment.total)}
            </p>
          </div>
        ) : confirmation.paiement_moyen === 'a_la_livraison' ? (
          <div className="mt-5 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3 text-left">
            <p className="flex items-center gap-2 text-sm font-semibold text-primary">
              <Banknote className="h-4 w-4" />
              Paiement à la livraison
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Réglez {formatPrice(confirmation.total)} en espèces à la remise de votre commande.
            </p>
          </div>
        ) : (
          <>
            <PaymentFedaPay
              references={(confirmation.orders || []).map((order) => order.reference)}
              total={confirmation.total}
            />
            <PaymentMobileMoney
              references={(confirmation.orders || []).map((order) => order.reference)}
              total={confirmation.total}
              onPaid={setPayment}
            />
            <details className="mt-4 rounded-2xl border border-border bg-card">
              <summary className="cursor-pointer px-5 py-3 text-sm font-semibold text-muted-foreground">
                Mode test (sandbox)
              </summary>
              <div className="px-5 pb-5">
                <PaymentSandbox
                  references={(confirmation.orders || []).map((order) => order.reference)}
                  total={confirmation.total}
                  onPaid={setPayment}
                />
              </div>
            </details>
          </>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button asChild className="rounded-full">
            <Link to="/mes-commandes">
              Suivre mes commandes
              <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
          </Button>
          <Button asChild variant="outline" className="rounded-full">
            <Link to="/espace-client">Continuer mes achats</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-md py-12 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent/10 text-accent">
          <ShoppingBasket className="h-6 w-6" strokeWidth={1.6} />
        </span>
        <h1 className="mt-5 font-heading text-3xl leading-tight">Votre panier est vide</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Parcourez le marché et ajoutez les produits qui vous intéressent.
        </p>
        <Button asChild className="mt-6 rounded-full">
          <Link to="/espace-client">Découvrir le marché</Link>
        </Button>
      </div>
    );
  }

  return (
    <div>
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
        Panier
      </p>
      <h1 className="font-heading text-3xl leading-tight sm:text-4xl">
        {count} article{count > 1 ? 's' : ''} dans votre panier
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {vendors > 1
          ? `Ces articles viennent de ${vendors} boutiques : la commande sera répartie en ${vendors} commandes.`
          : 'Tous ces articles viennent de la même boutique.'}
      </p>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-5">
        <div className="min-w-0 space-y-4 lg:col-span-3">
          {importNotice && (
            <p className="rounded-xl border border-primary/25 bg-primary/5 px-4 py-2.5 text-sm text-primary">
              {importNotice}
            </p>
          )}
          {groups.map(([vendeur, lines]) => (
            <div key={vendeur} className="overflow-hidden rounded-2xl border border-border bg-card">
              <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
                <p className="truncate text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  {vendeur}
                </p>
                <p className="shrink-0 font-heading text-sm">
                  {formatPrice(lines.reduce((sum, line) => sum + line.prix * line.quantite, 0))}
                </p>
              </div>
              {lines.map((line) => (
                <CartLine key={line.product_id} item={line} />
              ))}
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-4">
            <Link
              to="/espace-client"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
            >
              Continuer mes achats
            </Link>
            <button
              type="button"
              onClick={shareCart}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
            >
              <Share2 className="h-3.5 w-3.5" />
              {shareFeedback || 'Partager le panier'}
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="lg:col-span-2">
          <div className="rounded-2xl border border-border bg-card p-5">
            <h2 className="font-heading text-xl">Livraison</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Le vendeur vous contactera pour convenir de la remise.
            </p>

            <div className="mt-4 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="nom">Votre nom</Label>
                <Input id="nom" value={form.nom} onChange={update('nom')} placeholder="Nom complet" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="telephone">Téléphone</Label>
                <Input
                  id="telephone"
                  value={form.telephone}
                  onChange={update('telephone')}
                  placeholder="+228 90 00 00 00"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="adresse">Adresse de livraison</Label>
                <Textarea
                  id="adresse"
                  value={form.adresse}
                  onChange={update('adresse')}
                  rows={3}
                  placeholder="Quartier, rue, point de repère"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="notes">Note pour le vendeur (optionnel)</Label>
                <Textarea
                  id="notes"
                  value={form.notes}
                  onChange={update('notes')}
                  rows={2}
                  placeholder="Horaires, instructions de livraison..."
                />
              </div>
            </div>

            <div className="mt-4 space-y-1.5">
              <Label>Moyen de paiement</Label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: 'en_ligne', label: 'En ligne', hint: 'Après la commande' },
                  { value: 'a_la_livraison', label: 'À la livraison', hint: 'Espèces à la remise' },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, paiement: option.value }))}
                    className={`rounded-xl border px-3 py-2.5 text-left text-sm transition-colors ${
                      form.paiement === option.value
                        ? 'border-accent bg-accent/5 font-semibold text-foreground'
                        : 'border-border text-muted-foreground hover:border-accent/50'
                    }`}
                  >
                    <span className="block">{option.label}</span>
                    <span className="block text-[11px] font-normal text-muted-foreground">{option.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 space-y-1.5">
              {promo ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                    <TicketPercent className="h-3.5 w-3.5" />
                    {promo.code} appliqué
                  </span>
                  <button
                    type="button"
                    onClick={() => { setPromo(null); setPromoInput(''); }}
                    className="text-muted-foreground hover:text-foreground"
                    aria-label="Retirer le code promo"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Input
                    value={promoInput}
                    onChange={(event) => setPromoInput(event.target.value.toUpperCase())}
                    onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyPromo(); } }}
                    placeholder="Code promo"
                    className="h-9 uppercase"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="h-9 shrink-0 rounded-full"
                    onClick={applyPromo}
                    disabled={promoLoading || !promoInput.trim()}
                  >
                    {promoLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Appliquer'}
                  </Button>
                </div>
              )}
              {promoError && <p className="text-xs text-destructive">{promoError}</p>}
            </div>

            <div className="mt-5 space-y-1.5 border-t border-border pt-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Sous-total</span>
                <span>{formatPrice(subtotal)}</span>
              </div>
              {promo && (
                <div className="flex items-center justify-between text-sm text-primary">
                  <span>Remise ({promo.code})</span>
                  <span>-{formatPrice(subtotal - discountedTotal)}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Total</span>
                <span className="font-heading text-2xl leading-none">{formatPrice(discountedTotal)}</span>
              </div>
            </div>

            {error && <p className="mt-3 text-sm text-destructive">{error}</p>}

            {!user && (
              <p className="mt-3 rounded-xl border border-border bg-secondary/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                Vous pouvez préparer votre commande sans compte — la connexion sera demandée à la
                validation.
              </p>
            )}

            <Button type="submit" className="mt-4 w-full rounded-full" disabled={sending}>
              {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Valider ma commande
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}