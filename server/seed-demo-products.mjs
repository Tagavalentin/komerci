// Seed démo : insère des catégories + ~20 produits avec images locales
// pour le compte vendeur existant. Usage : node seed-demo-products.mjs
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool, query, one } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS = path.join(__dirname, 'uploads');
const newId = () => crypto.randomUUID();

const SELLER_EMAIL = process.env.SEED_SELLER_EMAIL || 'test@komerci.dev';

const CATEGORIES = [
  { nom: 'Alimentation', description: 'Produits alimentaires et épicerie' },
  { nom: 'Mode', description: 'Vêtements et accessoires' },
  { nom: 'Maison & Déco', description: 'Mobilier, déco et articles de la maison' },
  { nom: 'Électronique', description: 'Appareils et accessoires électroniques' },
  { nom: 'Beauté & Soins', description: 'Cosmétiques et produits de soin' },
  { nom: 'Sport & Loisirs', description: 'Équipements sportifs et loisirs' },
];

// [nom, description, prix FCFA, stock, catégorie, seed image]
const PRODUCTS = [
  ['Riz parfumé 25 kg', 'Sac de riz parfumé grains longs, qualité premium.', 18500, 40, 'Alimentation', 'rice'],
  ['Huile végétale 5 L', 'Huile de palme raffinée, bouteille 5 litres.', 6200, 60, 'Alimentation', 'oil'],
  ['Café arabica 1 kg', 'Café moulu ou en grains, torréfaction artisanale.', 4500, 35, 'Alimentation', 'coffee'],
  ['Miel pur 500 g', 'Miel naturel non traité, pot en verre.', 2800, 25, 'Alimentation', 'honey'],
  ['Pâtes spaghetti 500 g x10', 'Lot de 10 paquets de spaghetti.', 3500, 80, 'Alimentation', 'pasta'],
  ['Tomates concentrées 400 g x12', 'Lot de 12 boîtes de concentré de tomates.', 4800, 50, 'Alimentation', 'tomato'],
  ['T-shirt coton bio', 'T-shirt unisexe en coton bio, plusieurs coloris.', 3500, 120, 'Mode', 'tshirt'],
  ['Robe wax authentique', 'Robe en tissu wax, coupe droite élégante.', 15000, 30, 'Mode', 'dress'],
  ['Sac à main cuir', 'Sac porté main en cuir véritable,doublure intérieure.', 22000, 15, 'Mode', 'bag'],
  ['Chaussures running', 'Chaussures de running amorties, semelle renforcée.', 28000, 20, 'Mode', 'shoes'],
  ['Lampe solaire LED', 'Lampe solaire rechargeable, 3 intensités.', 5500, 45, 'Maison & Déco', 'lamp'],
  ['Casseroleset 5 pièces', 'Batterie de cuisine antiadhésive, induction compatible.', 32000, 12, 'Maison & Déco', 'cookware'],
  ['Litera de jardin', 'Chaise longue pliable en aluminium et toile.', 9500, 18, 'Maison & Déco', 'garden'],
  ['Tapis berbère 120x180', 'Tapis tissé main, motifs berbères.', 18000, 10, 'Maison & Déco', 'carpet'],
  ['Écouteurs Bluetooth', 'Écouteurs sans fil, réduction de bruit, 30h autonomie.', 12000, 55, 'Électronique', 'earbuds'],
  ['Smartphone entrée de gamme', '6,5" HD+, 128 Go, double SIM, batterie 5000 mAh.', 85000, 8, 'Électronique', 'phone'],
  ['Enceinte portable', 'Enceinte Bluetooth étanche IPX7, 20h de lecture.', 9500, 40, 'Électronique', 'speaker'],
  ['Chargeur solaire 20W', 'Panneau solaire pliable avec double USB.', 7500, 33, 'Électronique', 'solar'],
  ['Savon noir africain', 'Savon noir traditionnels en pain de 200 g, lot de 6.', 3000, 90, 'Beauté & Soins', 'soap'],
  ['Huile de karité pure', 'Beurre de karité non raffiné, pot 250 g.', 4500, 48, 'Beauté & Soins', 'karite'],
  ['Parfum Oud royal', 'Eau de parfum Oud royal, flacon 100 ml.', 35000, 14, 'Beauté & Soins', 'perfume'],
  ['Ballon de foot pro', 'Ballon de football homologué match, taille 5.', 8000, 25, 'Sport & Loisirs', 'ball'],
  ['Vélo tout-terrain', 'VTT 29" shimano 21 vitesses, cadre aluminium.', 185000, 5, 'Sport & Loisirs', 'bike'],
  ['Tente 4 places', 'Tente imperméable 4 places, montage rapide.', 45000, 9, 'Sport & Loisirs', 'tent'],
];

async function downloadImage(seed, file) {
  const url = `https://picsum.photos/seed/komerci-${seed}/640/640`;
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} pour ${url}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

async function ensureCategories() {
  const existing = await query("SELECT id, data FROM records WHERE entity='Category'");
  const byName = new Map(
    existing.map((r) => {
      const d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
      return [d.nom, r.id];
    }),
  );
  const map = new Map();
  for (const cat of CATEGORIES) {
    if (byName.has(cat.nom)) {
      map.set(cat.nom, byName.get(cat.nom));
      continue;
    }
    const id = newId();
    await query('INSERT INTO records (id, entity, data, created_by_id) VALUES (?, ?, ?, NULL)', [
      id,
      'Category',
      JSON.stringify(cat),
    ]);
    map.set(cat.nom, id);
    console.log(`+ catégorie "${cat.nom}"`);
  }
  return map;
}

async function main() {
  fs.mkdirSync(UPLOADS, { recursive: true });
  const seller = await one('SELECT * FROM users WHERE email = ?', [SELLER_EMAIL.toLowerCase()]);
  if (!seller) {
    console.error(`Vendeur introuvable : ${SELLER_EMAIL}`);
    process.exit(1);
  }
  console.log(`Vendeur : ${seller.email} (${seller.id}) — boutique "${seller.store_name || ''}"`);

  const catMap = await ensureCategories();

  const existing = await query(
    "SELECT id, data FROM records WHERE entity='Product' AND created_by_id = ?",
    [seller.id],
  );
  const existingNames = new Set(
    existing.map((r) => {
      const d = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
      return d.nom;
    }),
  );

  let created = 0;
  for (const [i, [nom, description, prix, stock, catNom, seed]] of PRODUCTS.entries()) {
    if (existingNames.has(nom)) {
      console.log(`= ignoré (existe) : ${nom}`);
      continue;
    }
    const file = path.join(UPLOADS, `demo-${String(i + 1).padStart(2, '0')}-${seed}.jpg`);
    if (!fs.existsSync(file)) {
      try {
        await downloadImage(seed, file);
      } catch (e) {
        console.error(`✗ image ${seed} : ${e.message}`);
        continue;
      }
    }
    const data = {
      nom,
      description,
      prix,
      stock,
      image: `/api/uploads/${path.basename(file)}`,
      category_id: catMap.get(catNom) || null,
      category_nom: catNom,
      vendeur_nom: seller.store_name || seller.full_name || '',
    };
    await query('INSERT INTO records (id, entity, data, created_by_id) VALUES (?, ?, ?, ?)', [
      newId(),
      'Product',
      JSON.stringify(data),
      seller.id,
    ]);
    created++;
    console.log(`+ produit : ${nom} (${prix} FCFA)`);
  }
  console.log(`\nTerminé : ${created} produit(s) créé(s).`);
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
