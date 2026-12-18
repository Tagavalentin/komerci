// @ts-nocheck
import React, { useEffect, useState } from 'react';
import { Loader2, Pencil, Plus, TicketPercent, Trash2 } from 'lucide-react';
import { api } from '@/api/client';
import PageHeader from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { formatPrice } from '@/lib/format';
import { cn } from '@/lib/utils';

const EMPTY = {
  code: '',
  type: 'percent',
  valeur: '',
  actif: true,
  expire_le: '',
  limite: '',
};

function promoStatus(promo) {
  if (promo.actif === false) return { label: 'Désactivé', tone: 'muted' };
  if (promo.expire_le && new Date(promo.expire_le).getTime() < Date.now()) {
    return { label: 'Expiré', tone: 'muted' };
  }
  if (Number(promo.limite) > 0 && (Number(promo.utilise) || 0) >= Number(promo.limite)) {
    return { label: 'Épuisé', tone: 'muted' };
  }
  return { label: 'Actif', tone: 'live' };
}

function describePromo(promo) {
  const valeur = Number(promo.valeur) || 0;
  if (promo.type === 'percent') return `-${valeur} %`;
  return `-${formatPrice(valeur)}`;
}

export default function AdminPromos() {
  const { toast } = useToast();
  const [promos, setPromos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    const page = await api.entities.Promo.list({ sort: '-created_date' });
    setPromos(page.items || []);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY);
    setError('');
    setFormOpen(true);
  };

  const openEdit = (promo) => {
    setEditing(promo);
    setForm({
      code: promo.code || '',
      type: promo.type === 'fixed' ? 'fixed' : 'percent',
      valeur: promo.valeur ?? '',
      actif: promo.actif !== false,
      expire_le: promo.expire_le ? String(promo.expire_le).slice(0, 10) : '',
      limite: promo.limite ?? '',
    });
    setError('');
    setFormOpen(true);
  };

  async function handleSubmit(event) {
    event.preventDefault();
    const code = form.code.trim().toUpperCase();
    const valeur = Number(form.valeur);
    if (!code) {
      setError('Le code est obligatoire.');
      return;
    }
    if (!Number.isFinite(valeur) || valeur <= 0) {
      setError('La valeur de la remise doit être supérieure à 0.');
      return;
    }
    if (form.type === 'percent' && valeur > 100) {
      setError('Une remise en pourcentage ne peut pas dépasser 100 %.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload = {
        code,
        type: form.type,
        valeur,
        actif: form.actif,
        expire_le: form.expire_le ? new Date(`${form.expire_le}T23:59:59`).toISOString() : '',
        limite: form.limite === '' ? null : Math.max(1, Math.floor(Number(form.limite) || 0)),
      };
      if (editing) {
        await api.entities.Promo.update(editing.id, payload);
      } else {
        await api.entities.Promo.create(payload);
      }
      setFormOpen(false);
      await load();
      toast({ title: editing ? 'Code promo mis à jour' : 'Code promo créé' });
    } catch (e) {
      setError(e?.message || "L'enregistrement a échoué.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(promo) {
    try {
      await api.entities.Promo.update(promo.id, { actif: promo.actif === false });
      setPromos((prev) =>
        prev.map((p) => (p.id === promo.id ? { ...p, actif: promo.actif === false } : p)),
      );
    } catch {
      toast({ title: 'Action impossible', variant: 'destructive' });
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    const target = deleting;
    setDeleting(null);
    try {
      await api.entities.Promo.delete(target.id);
      setPromos((prev) => prev.filter((p) => p.id !== target.id));
      toast({ title: 'Code promo supprimé' });
    } catch {
      toast({ title: 'Suppression impossible', variant: 'destructive' });
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Codes promo"
        description="Créez des remises en % ou en montant, avec date d'expiration et limite d'utilisation."
        action={
          <Button className="rounded-full" onClick={openCreate}>
            <Plus className="mr-2 h-4 w-4" />
            Nouveau code
          </Button>
        }
      />

      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        {loading ? (
          <div className="space-y-3 p-4">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : promos.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <TicketPercent className="mx-auto h-8 w-8 text-muted-foreground" strokeWidth={1.5} />
            <p className="mt-3 font-heading text-xl">Aucun code promo</p>
            <p className="mx-auto mt-2 max-w-xs text-sm text-muted-foreground">
              Créez votre premier code pour offrir des remises à vos clients.
            </p>
          </div>
        ) : (
          promos.map((promo) => {
            const status = promoStatus(promo);
            return (
              <div
                key={promo.id}
                className="flex items-center gap-3 border-b border-border px-4 py-3.5 last:border-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-mono text-sm font-semibold tracking-wide">
                      {promo.code}
                    </p>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                        status.tone === 'live'
                          ? 'bg-primary/10 text-primary'
                          : 'bg-secondary text-muted-foreground',
                      )}
                    >
                      {status.label}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {describePromo(promo)}
                    {promo.limite ? ` · ${Number(promo.utilise) || 0}/${promo.limite} utilisations` : ''}
                    {promo.expire_le ? ` · expire le ${String(promo.expire_le).slice(0, 10)}` : ''}
                  </p>
                </div>
                <Switch
                  checked={promo.actif !== false}
                  onCheckedChange={() => toggleActive(promo)}
                  aria-label={promo.actif === false ? 'Activer le code' : 'Désactiver le code'}
                />
                <Button variant="ghost" size="icon" aria-label="Modifier" onClick={() => openEdit(promo)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" aria-label="Supprimer" onClick={() => setDeleting(promo)}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            );
          })
        )}
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-heading text-2xl">
              {editing ? 'Modifier le code promo' : 'Nouveau code promo'}
            </DialogTitle>
            <DialogDescription>
              Le client saisit ce code dans son panier pour obtenir la remise.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="promo-code">Code</Label>
              <Input
                id="promo-code"
                value={form.code}
                onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                placeholder="BIENVENUE10"
                className="font-mono uppercase"
                maxLength={30}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Type de remise</Label>
                <Select
                  value={form.type}
                  onValueChange={(value) => setForm((p) => ({ ...p, type: value }))}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="percent">Pourcentage (%)</SelectItem>
                    <SelectItem value="fixed">Montant fixe (FCFA)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="promo-valeur">
                  {form.type === 'percent' ? 'Valeur (%)' : 'Valeur (FCFA)'}
                </Label>
                <Input
                  id="promo-valeur"
                  type="number"
                  min="1"
                  value={form.valeur}
                  onChange={(e) => setForm((p) => ({ ...p, valeur: e.target.value }))}
                  placeholder={form.type === 'percent' ? '10' : '1000'}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="promo-expire">Expire le (optionnel)</Label>
                <Input
                  id="promo-expire"
                  type="date"
                  value={form.expire_le}
                  onChange={(e) => setForm((p) => ({ ...p, expire_le: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="promo-limite">Limite d'utilisation (optionnel)</Label>
                <Input
                  id="promo-limite"
                  type="number"
                  min="1"
                  value={form.limite}
                  onChange={(e) => setForm((p) => ({ ...p, limite: e.target.value }))}
                  placeholder="Illimité"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <Switch
                checked={form.actif}
                onCheckedChange={(checked) => setForm((p) => ({ ...p, actif: checked }))}
              />
              Code actif
            </label>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" className="rounded-full" onClick={() => setFormOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" className="rounded-full" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Enregistrer
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer ce code promo ?</AlertDialogTitle>
            <AlertDialogDescription>
              « {deleting?.code} » ne sera plus utilisable par les clients.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
