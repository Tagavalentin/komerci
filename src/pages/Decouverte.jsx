// @ts-nocheck
import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Search,
  GitCompare,
  Heart,
  ShoppingBasket,
  Smartphone,
  Banknote,
  CreditCard,
  Truck,
  FileText,
  Star,
  Store,
  TicketPercent,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import Brand from '@/components/layout/Brand';

const SECTIONS = [
  {
    icon: Search,
    title: 'Trouvez ce qu’il vous faut',
    text: 'Parcourez le catalogue de toutes les boutiques de la ville : recherche par nom ou description, filtres par prix et par boutique, tri par prix ou par note.',
  },
  {
    icon: GitCompare,
    title: 'Comparez avant d’acheter',
    text: 'Ajoutez jusqu’à 4 produits au comparateur pour les examiner côte à côte : prix, stock, boutique, note et description.',
  },
  {
    icon: Heart,
    title: 'Gardez vos coups de cœur',
    text: 'Marquez vos produits préférés : vos favoris vous suivent d’un appareil à l’autre une fois connecté.',
  },
  {
    icon: Store,
    title: 'Achetez directement aux boutiques',
    text: 'Chaque vendeur a sa boutique avec son catalogue et ses avis. Vous commandez sans intermédiaire.',
  },
];

const ORDER_STEPS = [
  {
    icon: ShoppingBasket,
    title: 'Composez votre panier',
    text: 'Ajoutez des articles, choisissez vos variantes (tailles, couleurs) et appliquez un code promo si vous en avez un. Le panier fonctionne même sans compte.',
  },
  {
    icon: CreditCard,
    title: 'Choisissez votre paiement',
    text: 'Payez en ligne par carte via FedaPay, par Mobile Money (MTN MoMo, Orange Money) ou simplement à la livraison en espèces.',
  },
  {
    icon: Truck,
    title: 'Suivez votre livraison',
    text: 'Chaque commande affiche sa progression : reçue, en préparation, expédiée avec transporteur et numéro de suivi, puis livrée.',
  },
  {
    icon: FileText,
    title: 'Téléchargez votre facture',
    text: 'Une facture PDF est disponible pour chaque commande, côté client comme côté vendeur.',
  },
];

const TRUST_POINTS = [
  { icon: Smartphone, text: 'Mobile Money : MTN MoMo et Orange Money' },
  { icon: Banknote, text: 'Paiement à la livraison en espèces' },
  { icon: Star, text: 'Avis clients sur chaque produit' },
  { icon: TicketPercent, text: 'Codes promo et remises' },
];

export default function Decouverte() {
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-4">
          <Brand />
          <div className="flex items-center gap-1 sm:gap-2">
            <Button variant="ghost" asChild className="rounded-full text-sm">
              <Link to="/login">Se connecter</Link>
            </Button>
            <Button asChild className="rounded-full text-sm">
              <Link to="/register">Créer un compte</Link>
            </Button>
          </div>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 py-14 lg:py-20">
          <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            Pour les acheteurs
          </p>
          <h1 className="max-w-3xl font-heading text-[2.4rem] leading-[1.05] sm:text-6xl">
            Tout ce qu’il faut savoir
            <span className="text-accent"> pour acheter sur Komerci.</span>
          </h1>
          <p className="mt-6 max-w-xl text-base leading-relaxed text-muted-foreground">
            Komerci est la marketplace locale : les produits des commerçants et artisans de votre
            ville, réunis dans un seul catalogue — avec paiement en ligne, Mobile Money ou à la
            livraison.
          </p>
        </section>

        <section className="border-t border-border bg-card/50">
          <div className="mx-auto max-w-6xl px-5 py-16">
            <div className="mb-10 max-w-xl">
              <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
                Trouver et choisir
              </p>
              <h2 className="font-heading text-3xl leading-tight sm:text-4xl">
                Un catalogue pensé pour décider.
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {SECTIONS.map((section) => {
                const Icon = section.icon;
                return (
                  <div key={section.title} className="rounded-2xl border border-border bg-card p-6">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Icon className="h-5 w-5" strokeWidth={1.7} />
                    </span>
                    <h3 className="mt-5 font-heading text-lg leading-snug">{section.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{section.text}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16 lg:py-20">
          <div className="mb-10 max-w-xl">
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
              Commander et être livré
            </p>
            <h2 className="font-heading text-3xl leading-tight sm:text-4xl">
              De la commande à la livraison, tout est suivi.
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
            {ORDER_STEPS.map((step, index) => {
              const Icon = step.icon;
              return (
                <div key={step.title} className="flex gap-4 rounded-2xl border border-border bg-card p-5">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent/10 text-accent">
                    <Icon className="h-5 w-5" strokeWidth={1.7} />
                  </span>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                      Étape {index + 1}
                    </p>
                    <h3 className="mt-1 font-heading text-lg leading-snug">{step.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="border-t border-border bg-card/50">
          <div className="mx-auto max-w-6xl px-5 py-16">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {TRUST_POINTS.map((point) => {
                const Icon = point.icon;
                return (
                  <div key={point.text} className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3.5">
                    <Icon className="h-4 w-4 shrink-0 text-accent" strokeWidth={1.8} />
                    <p className="text-xs font-medium leading-snug">{point.text}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 pb-16">
          <div className="rounded-[2rem] bg-primary px-7 py-12 text-primary-foreground sm:px-12">
            <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-xl">
                <h2 className="font-heading text-3xl leading-tight sm:text-4xl">
                  Prêt à faire vos courses autrement ?
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-primary-foreground/70">
                  Créez votre compte gratuit et explorez le marché dès maintenant.
                </p>
              </div>
              <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
                <Button asChild size="lg" className="rounded-full bg-primary-foreground text-primary hover:bg-primary-foreground/90">
                  <Link to="/register">
                    Créer un compte
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="rounded-full border-primary-foreground/40 bg-transparent text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground">
                  <Link to="/login">Se connecter</Link>
                </Button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-5 py-8 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>Komerci — le marché local, en ligne.</p>
          <div className="flex gap-5">
            <Link to="/login" className="hover:text-foreground">Se connecter</Link>
            <Link to="/register" className="hover:text-foreground">Créer un compte</Link>
            <Link to="/vendre" className="hover:text-foreground">Vendre sur Komerci</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
