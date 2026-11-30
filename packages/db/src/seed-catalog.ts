// Seeds the catalogue the storefront sells: the attributes (shape, scent,
// colour, size, addon) and one variant per sellable combination.
//
// The storefront resolves a customer's choice to a catalogue SKU and takes
// the price from it — a choice without a variant cannot be ordered. A fresh
// database therefore needs this catalogue before the shop can take an
// order.
//
//   DATABASE_URL=postgresql://... bun run --filter @lotr/db seed:catalog
//
// The script is idempotent: attributes and variants that already exist
// (matched on their slug) are left alone.

import { db, client } from './index';
import { catalogAttributes, soapVariants, stockMovements, variantAttributes } from './schema';

// The names match the storefront's own option lists (packages/app/types.ts)
// so a selection resolves to a SKU.
const SHAPES = [
  { name: 'Square', slug: 'shape-square', sizes: [50, 75, 100] },
  { name: 'Circle', slug: 'shape-circle', sizes: [50, 75, 100] },
  { name: 'Heart', slug: 'shape-heart', sizes: [50, 63, 75] },
  { name: 'Oval Flat', slug: 'shape-oval-flat', sizes: [50, 68, 85] },
  { name: 'Oval with Dip', slug: 'shape-oval-dip', sizes: [35, 43, 50] },
];

const SCENTS = [
  { name: 'Lavender', slug: 'scent-lavender', premium: 2 },
  { name: 'Citronella', slug: 'scent-citronella', premium: 0 },
  { name: 'Coconut', slug: 'scent-coconut', premium: 0 },
  { name: 'Lemongrass', slug: 'scent-lemongrass', premium: 0 },
];

// Colour is a cosmetic choice in the storefront: it is not part of the SKU
// and does not change the price. The attributes exist so the operator can
// see and edit the palette.
const COLORS = [
  { name: 'White', slug: 'color-white' },
  { name: 'Yellow', slug: 'color-yellow' },
  { name: 'Pink', slug: 'color-pink' },
  { name: 'Green', slug: 'color-green' },
  { name: 'Blue', slug: 'color-blue' },
  { name: 'Purple', slug: 'color-purple' },
];

const ADDON = { name: 'Lavender Pieces', slug: 'addon-lavender-pieces', price: 5 };

// Only these scents offer the dried lavender pieces in the storefront.
const ADDON_SCENTS = new Set(['Lavender', 'Coconut']);

const BASE_PRICE = 8;
const PRICE_PER_GRAM = 0.06;
const INITIAL_STOCK = 25;

function priceFor(grams: number, scentPremium: number, withAddon: boolean): string {
  const price = BASE_PRICE + grams * PRICE_PER_GRAM + scentPremium + (withAddon ? ADDON.price : 0);
  return price.toFixed(2);
}

async function upsertAttributes() {
  const wanted = [
    ...SHAPES.map((s, i) => ({ type: 'shape', name: s.name, slug: s.slug, displayOrder: i })),
    ...SCENTS.map((s, i) => ({ type: 'scent', name: s.name, slug: s.slug, displayOrder: i })),
    ...COLORS.map((c, i) => ({ type: 'color', name: c.name, slug: c.slug, displayOrder: i })),
    { type: 'addon', name: ADDON.name, slug: ADDON.slug, displayOrder: 0 },
  ];

  const existing = await db.select().from(catalogAttributes);
  const bySlug = new Map(existing.map((a) => [a.slug, a]));

  for (const attr of wanted) {
    if (bySlug.has(attr.slug)) continue;
    const [row] = await db
      .insert(catalogAttributes)
      .values({
        type: attr.type,
        name: attr.name,
        slug: attr.slug,
        displayOrder: attr.displayOrder,
      })
      .returning();
    bySlug.set(attr.slug, row);
  }
  return bySlug;
}

async function main() {
  const bySlug = await upsertAttributes();

  // One size attribute per gram value in the catalogue. The storefront
  // works in grams ("50") and matches both spellings, so the catalogue can
  // name them the way an operator would ("50g").
  const sizeSlugs = new Map<string, string>();
  for (const shape of SHAPES) {
    for (const grams of shape.sizes) {
      const slug = `size-${grams}g`;
      sizeSlugs.set(String(grams), slug);
      if (!bySlug.has(slug)) {
        const [row] = await db
          .insert(catalogAttributes)
          .values({ type: 'size', name: `${grams}g`, slug, displayOrder: grams })
          .returning();
        bySlug.set(slug, row);
      }
    }
  }

  const existingVariants = await db.select({ id: soapVariants.id, slug: soapVariants.slug }).from(soapVariants);
  const knownSlugs = new Set(existingVariants.map((v) => v.slug));

  let created = 0;
  let skipped = 0;

  for (const shape of SHAPES) {
    for (const scent of SCENTS) {
      for (const grams of shape.sizes) {
        const variants = [
          { suffix: '', addon: false },
          ...(ADDON_SCENTS.has(scent.name) ? [{ suffix: ' + Lavender Pieces', addon: true }] : []),
        ];

        for (const variant of variants) {
          const name = `${shape.name} ${scent.name} ${grams}g${variant.suffix}`;
          const slug = `${shape.slug.replace('shape-', '')}-${scent.slug.replace('scent-', '')}-${grams}g${variant.addon ? '-lavender-pieces' : ''}`;
          if (knownSlugs.has(slug)) {
            skipped += 1;
            continue;
          }

          const [row] = await db
            .insert(soapVariants)
            .values({ name, slug, unitPrice: priceFor(grams, scent.premium, variant.addon), enabled: true })
            .returning();

          const sizeSlug = sizeSlugs.get(String(grams));
          const links = [
            bySlug.get(shape.slug),
            bySlug.get(scent.slug),
            ...(sizeSlug ? [bySlug.get(sizeSlug)] : []),
            ...(variant.addon ? [bySlug.get(ADDON.slug)] : []),
          ].filter((a): a is NonNullable<typeof a> => Boolean(a));

          await db.insert(variantAttributes).values(
            links.map((attr) => ({
              variantId: row.id,
              attributeId: attr.id,
              value: attr.name,
            })),
          );

          await db.insert(stockMovements).values({
            variantId: row.id,
            type: 'adjustment',
            quantity: INITIAL_STOCK,
            reason: 'Opening stock (seed)',
          });

          knownSlugs.add(slug);
          created += 1;
        }
      }
    }
  }

  console.log(`Catalogue seeded: ${created} variants created, ${skipped} already present.`);
}

main()
  .catch((err) => {
    console.error('Catalogue seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.end({ timeout: 5 });
  });
