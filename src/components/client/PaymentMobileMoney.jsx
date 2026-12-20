// @ts-nocheck
import React, { useEffect, useState } from 'react';
import { Loader2, Smartphone, ShieldCheck } from 'lucide-react';
import { api } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatPrice } from '@/lib/format';

const FALLBACK_OPERATORS = [
  { value: 'mtn', label: 'MTN MoMo' },
  { value: 'orange', label: 'Orange Money' },
];

// Paiement Mobile Money : avec une clé FedaPay configurée, la demande part
// réellement vers l'opérateur (Moov / TogoCom au Togo) ; sinon simulation.
export default function PaymentMobileMoney({ references, total, onPaid }) {
  const [operateur, setOperateur] = useState('');
  const [telephone, setTelephone] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [settings, setSettings] = useState(null);

  useEffect(() => {
    api.app.getPublicSettings()
      .then((data) => setSettings(data?.public_settings || null))
      .catch(() => setSettings(null));
  }, []);

  const mode = settings?.mobile_money || 'sandbox';
  const operators = settings?.mobile_money_operators?.length
    ? settings.mobile_money_operators
    : FALLBACK_OPERATORS;
  const current = operators.find((op) => op.value === operateur) || operators[0];

  async function handlePay(event) {
    event.preventDefault();
    setError('');
    setSending(true);
    try {
      const response = await api.functions.invoke('payMobileMoney', {
        references,
        operateur: current.value,
        telephone,
      });
      onPaid(response);
    } catch (e) {
      setError(e?.data?.error || e?.message || "Le paiement n'a pas abouti.");
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={handlePay} className="mt-4 rounded-2xl border border-border bg-card p-5 text-left">
      <div className="flex items-center gap-2">
        <Smartphone className="h-4 w-4 text-accent" />
        <h2 className="font-heading text-lg leading-none">Mobile Money</h2>
        <span className="ml-auto rounded-full bg-accent/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent">
          {mode === 'fedapay' ? 'Mobile Money' : 'Sandbox'}
        </span>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {mode === 'fedapay'
          ? 'Paie avec ton Mobile Money : tu recevras une demande de confirmation sur ton téléphone.'
          : 'Paie avec MTN MoMo ou Orange Money : tu recevras une demande de confirmation sur ton téléphone.'}
      </p>

      <div className="mt-4 space-y-3">
        <div className="space-y-1.5">
          <Label>Opérateur</Label>
          <div className="grid grid-cols-2 gap-2">
            {operators.map((op) => (
              <button
                key={op.value}
                type="button"
                onClick={() => setOperateur(op.value)}
                className={`rounded-xl border px-3 py-2.5 text-left text-sm transition-colors ${
                  current.value === op.value
                    ? 'border-accent bg-accent/5 font-semibold text-foreground'
                    : 'border-border text-muted-foreground hover:border-accent/50'
                }`}
              >
                <span className="block">{op.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="momo-telephone">Numéro Mobile Money</Label>
          <Input
            id="momo-telephone"
            value={telephone}
            onChange={(event) => setTelephone(event.target.value)}
            inputMode="tel"
            placeholder="90 00 00 00"
            autoComplete="tel"
          />
        </div>
      </div>

      {error && <p className="mt-3 text-sm text-destructive">{error}</p>}

      <Button type="submit" className="mt-4 w-full rounded-full" disabled={sending || !telephone.trim()}>
        {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
        Payer {formatPrice(total)}
      </Button>
      {mode === 'sandbox' && (
        <p className="mt-2 text-center text-[11px] text-muted-foreground">
          Mode test : aucune demande USSD réelle n'est envoyée.
        </p>
      )}
    </form>
  );
}
