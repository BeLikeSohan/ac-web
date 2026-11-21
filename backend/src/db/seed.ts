import bcrypt from 'bcrypt';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export const DEMO_EMAIL = 'demo@astro.test';
export const DEMO_PASSWORD = 'Demo1234!';
export const DEMO_STORE_SLUG = 'deshi-threads';

type SeedProduct = Omit<schema.NewProduct, 'storeId' | 'price'> & {
  price: number;
};

const p = (
  sku: string,
  name: string,
  category: string,
  price: number,
  stock: number,
  description: string,
  attributes: Record<string, unknown>,
): SeedProduct => ({
  sku,
  name,
  category,
  price,
  stockQuantity: stock,
  description,
  attributes,
});

export const SEED_PRODUCTS: SeedProduct[] = [
  p(
    'PNJ-001',
    'Classic White Cotton Panjabi',
    'panjabi',
    1850,
    14,
    'Elegant white panjabi in soft cotton, perfect for Jummah and Eid. Aram-dayak and easy to wash.',
    { sizes: ['M', 'L', 'XL', 'XXL'], colors: ['White'], fabric: 'Cotton' },
  ),
  p(
    'PNJ-002',
    'Embroidered Maroon Panjabi',
    'panjabi',
    2950,
    8,
    'Maroon panjabi with hand-style embroidery on the collar and placket. Great for weddings and holud.',
    { sizes: ['M', 'L', 'XL'], colors: ['Maroon'], fabric: 'Cotton blend' },
  ),
  p(
    'PNJ-003',
    'Navy Blue Linen Panjabi',
    'panjabi',
    2350,
    0,
    'Lightweight linen panjabi that stays cool in the Dhaka heat. Currently out of stock.',
    { sizes: ['L', 'XL'], colors: ['Navy'], fabric: 'Linen' },
  ),
  p(
    'SAR-001',
    'Jamdani Saree - Sky Blue',
    'saree',
    8500,
    5,
    'Traditional Dhakai jamdani saree with woven floral motifs. A true heirloom piece, shundor and timeless.',
    {
      colors: ['Sky Blue'],
      fabric: 'Jamdani cotton',
      length: '6.3 m',
      blouse_piece: true,
    },
  ),
  p(
    'SAR-002',
    'Tangail Cotton Saree - Red & Black',
    'saree',
    3200,
    12,
    'Handloom Tangail saree with a bold red and black border. Comfortable for daily wear and puja.',
    { colors: ['Red', 'Black'], fabric: 'Tangail cotton', length: '6 m' },
  ),
  p(
    'SAR-003',
    'Silk Katan Saree - Emerald',
    'saree',
    12500,
    3,
    'Rich katan silk saree in emerald green with gold zari work. Bou-er jonno perfect for reception.',
    { colors: ['Emerald', 'Gold'], fabric: 'Katan silk', length: '6.3 m' },
  ),
  p(
    'KRT-001',
    'Printed Cotton Kurti - Floral',
    'kurti',
    1450,
    20,
    'Everyday cotton kurti with a floral print. Halka and breathable.',
    {
      sizes: ['S', 'M', 'L', 'XL'],
      colors: ['Mint', 'Peach'],
      fabric: 'Cotton',
    },
  ),
  p(
    'KRT-002',
    'Embroidered Georgette Kurti - Mustard',
    'kurti',
    2250,
    9,
    'Georgette kurti with neckline embroidery, a favourite for office and parties.',
    { sizes: ['S', 'M', 'L'], colors: ['Mustard'], fabric: 'Georgette' },
  ),
  p(
    'KRT-003',
    'Long Block Print Kurti',
    'kurti',
    1750,
    11,
    'Long-cut kurti with traditional block print, side slit and pockets.',
    {
      sizes: ['M', 'L', 'XL'],
      colors: ['Indigo', 'Off-white'],
      fabric: 'Cotton',
    },
  ),
  p(
    'TPC-001',
    'Three-Piece Lawn Set - Pastel Green',
    'three-piece',
    3450,
    10,
    'Unstitched three-piece set: printed lawn kameez, dupatta and plain salwar. Eid collection.',
    { colors: ['Pastel Green'], fabric: 'Lawn', stitched: false },
  ),
  p(
    'TPC-002',
    'Three-Piece Georgette Set - Wine',
    'three-piece',
    4950,
    6,
    'Stitched three-piece set in wine georgette with stone work. Party-r jonno darun.',
    {
      sizes: ['M', 'L', 'XL'],
      colors: ['Wine'],
      fabric: 'Georgette',
      stitched: true,
    },
  ),
  p(
    'TPC-003',
    'Three-Piece Cotton Set - Navy Check',
    'three-piece',
    2850,
    0,
    'Everyday cotton three-piece with checked kameez. Currently out of stock, restock coming soon.',
    {
      sizes: ['S', 'M', 'L'],
      colors: ['Navy'],
      fabric: 'Cotton',
      stitched: true,
    },
  ),
  p(
    'TSH-001',
    'Plain Crew Neck T-Shirt - Black',
    'tshirt',
    650,
    40,
    'Soft 180 GSM combed cotton t-shirt. Regular fit, valo quality.',
    {
      sizes: ['S', 'M', 'L', 'XL'],
      colors: ['Black'],
      fabric: 'Combed cotton',
    },
  ),
  p(
    'TSH-002',
    'Graphic Tee - Dhaka Skyline',
    'tshirt',
    850,
    25,
    'Printed graphic t-shirt featuring the Dhaka skyline. Unisex fit.',
    { sizes: ['M', 'L', 'XL'], colors: ['White', 'Grey'], fabric: 'Cotton' },
  ),
  p(
    'TSH-003',
    'Polo T-Shirt - Navy',
    'tshirt',
    990,
    18,
    'Pique polo with contrast collar, good for office casual.',
    {
      sizes: ['M', 'L', 'XL', 'XXL'],
      colors: ['Navy', 'Bottle Green'],
      fabric: 'Pique cotton',
    },
  ),
  p(
    'JNS-001',
    'Slim Fit Denim Jeans - Dark Blue',
    'jeans',
    2250,
    16,
    'Stretch denim slim-fit jeans with a dark wash. Comfortable for all-day wear.',
    {
      sizes: ['30', '32', '34', '36'],
      colors: ['Dark Blue'],
      fabric: 'Stretch denim',
    },
  ),
  p(
    'JNS-002',
    'Regular Fit Jeans - Black',
    'jeans',
    2050,
    7,
    'Classic regular-fit black jeans, durable and easy to style.',
    { sizes: ['30', '32', '34'], colors: ['Black'], fabric: 'Denim' },
  ),
  p(
    'HJB-001',
    'Chiffon Hijab - Dusty Rose',
    'hijab',
    550,
    30,
    'Light chiffon hijab that drapes beautifully. Jhamela-free, no pins needed.',
    {
      colors: ['Dusty Rose', 'Beige', 'Black'],
      fabric: 'Chiffon',
      size: '180x70 cm',
    },
  ),
  p(
    'HJB-002',
    'Premium Jersey Hijab - Black',
    'hijab',
    450,
    35,
    'Stretchy jersey hijab, comfortable for daily use and long hours.',
    { colors: ['Black', 'Grey', 'Navy'], fabric: 'Jersey' },
  ),
  p(
    'SND-001',
    "Leather Kolhapuri Sandal - Men's",
    'sandals',
    1650,
    13,
    'Handcrafted leather kolhapuri-style sandals. Strong and comfortable.',
    {
      sizes: ['40', '41', '42', '43', '44'],
      colors: ['Tan', 'Black'],
      material: 'Leather',
    },
  ),
  p(
    'SND-002',
    "Women's Flat Sandal - Gold",
    'sandals',
    1350,
    9,
    'Elegant flat sandals with gold strap, perfect with saree or three-piece.',
    {
      sizes: ['36', '37', '38', '39', '40'],
      colors: ['Gold', 'Silver'],
      material: 'Synthetic leather',
    },
  ),
  p(
    'BAG-001',
    'Jute Tote Bag - Handpainted',
    'bags',
    750,
    22,
    'Eco-friendly jute tote with hand-painted motifs from Bangladeshi artisans.',
    { colors: ['Natural', 'Red'], material: 'Jute', dimensions: '38x34 cm' },
  ),
  p(
    'BAG-002',
    "Women's Leather Handbag - Brown",
    'bags',
    3850,
    4,
    'Spacious brown leather handbag with zip compartments and a detachable strap.',
    {
      colors: ['Brown', 'Black'],
      material: 'Leather',
      dimensions: '32x24x12 cm',
    },
  ),
  p(
    'WCH-001',
    "Men's Analog Watch - Silver Dial",
    'watches',
    3250,
    6,
    'Stainless steel analog watch, water resistant, 1 year warranty.',
    {
      colors: ['Silver', 'Black'],
      material: 'Stainless steel',
      warranty: '1 year',
    },
  ),
  p(
    'WCH-002',
    "Women's Rose Gold Watch",
    'watches',
    2750,
    8,
    'Slim rose gold watch with a mesh strap. Bhalo gift idea.',
    { colors: ['Rose Gold'], material: 'Alloy', warranty: '6 months' },
  ),
];

/** Idempotent: safe to run on an already-seeded database. */
export async function seed(databaseUrl: string): Promise<void> {
  const pool = new Pool({ connectionString: databaseUrl });
  const db = drizzle(pool, { schema });
  try {
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
    await db.transaction(async (tx) => {
      await tx
        .insert(schema.merchants)
        .values({ name: 'Demo Merchant', email: DEMO_EMAIL, passwordHash })
        .onConflictDoNothing({ target: schema.merchants.email });
      const [merchant] = await tx
        .select()
        .from(schema.merchants)
        .where(eq(schema.merchants.email, DEMO_EMAIL));

      await tx
        .insert(schema.stores)
        .values({
          merchantId: merchant.id,
          name: 'Deshi Threads',
          slug: DEMO_STORE_SLUG,
        })
        .onConflictDoNothing({ target: schema.stores.slug });
      const [store] = await tx
        .select()
        .from(schema.stores)
        .where(eq(schema.stores.slug, DEMO_STORE_SLUG));

      await tx
        .insert(schema.products)
        .values(
          SEED_PRODUCTS.map((x) => ({
            ...x,
            price: x.price.toFixed(2),
            storeId: store.id,
          })),
        )
        .onConflictDoNothing({
          target: [schema.products.storeId, schema.products.sku],
        });
    });
    console.log(
      `Seeded ${DEMO_STORE_SLUG} (${SEED_PRODUCTS.length} products). Login: ${DEMO_EMAIL}`,
    );
  } finally {
    await pool.end();
  }
}
