// Demo data (FR-70) and demo reset (FR-71): a Pakistani restaurant ready to run the whole flow.
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { sql } from 'drizzle-orm';
import type { Db } from './client.js';
import * as t from './schema.js';
import type { Role } from '../../shared/enums.js';

/** Password for every demo account. Demo only: real installs create their own staff. */
export const DEMO_PASSWORD = 'demo1234';

type SizeSeed = [name: string, price: number];
type ItemSeed = { name: string; description: string; station: string; sizes: SizeSeed[] };

const STATIONS = ['Grill / BBQ', 'Karahi & Handi', 'Pizza', 'Drinks'] as const;

const MENU: { category: string; items: ItemSeed[] }[] = [
  {
    category: 'BBQ',
    items: [
      {
        name: 'Chicken Tikka',
        description: 'Charcoal-grilled leg piece with raita',
        station: 'Grill / BBQ',
        sizes: [['Regular', 650]],
      },
      {
        name: 'Seekh Kabab',
        description: 'Minced beef skewers',
        station: 'Grill / BBQ',
        sizes: [
          ['4 pcs', 700],
          ['8 pcs', 1350],
        ],
      },
      {
        name: 'Malai Boti',
        description: 'Creamy boneless chicken cubes',
        station: 'Grill / BBQ',
        sizes: [['Regular', 1100]],
      },
      {
        name: 'Reshmi Kabab',
        description: 'Soft chicken kabab, mild spice',
        station: 'Grill / BBQ',
        sizes: [['Regular', 950]],
      },
      {
        name: 'Mutton Chops',
        description: 'Marinated lamb chops, 4 pcs',
        station: 'Grill / BBQ',
        sizes: [['Regular', 2200]],
      },
    ],
  },
  {
    category: 'Karahi & Handi',
    items: [
      {
        name: 'Chicken Karahi',
        description: 'Tomato, ginger and green chilli',
        station: 'Karahi & Handi',
        sizes: [
          ['Half', 1600],
          ['Full', 3000],
        ],
      },
      {
        name: 'Mutton Karahi',
        description: 'Slow-cooked in its own fat',
        station: 'Karahi & Handi',
        sizes: [
          ['Half', 2800],
          ['Full', 5400],
        ],
      },
      {
        name: 'Chicken White Handi',
        description: 'Cream and black pepper',
        station: 'Karahi & Handi',
        sizes: [
          ['Half', 1500],
          ['Full', 2800],
        ],
      },
      {
        name: 'Daal Mash',
        description: 'Butter-tempered white lentils',
        station: 'Karahi & Handi',
        sizes: [['Regular', 650]],
      },
      {
        name: 'Chicken Biryani',
        description: 'Sindhi style with raita and salad',
        station: 'Karahi & Handi',
        sizes: [
          ['Single', 450],
          ['Full', 850],
        ],
      },
    ],
  },
  {
    category: 'Pizza',
    items: [
      {
        name: 'Chicken Tikka Pizza',
        description: 'Tikka chunks, onion, green chilli',
        station: 'Pizza',
        sizes: [
          ['Small', 900],
          ['Medium', 1500],
          ['Large', 2100],
        ],
      },
      {
        name: 'Chicken Fajita Pizza',
        description: 'Peppers, onion, fajita chicken',
        station: 'Pizza',
        sizes: [
          ['Small', 950],
          ['Medium', 1550],
          ['Large', 2200],
        ],
      },
      {
        name: 'Margherita',
        description: 'Tomato, mozzarella, basil',
        station: 'Pizza',
        sizes: [
          ['Small', 800],
          ['Medium', 1300],
          ['Large', 1800],
        ],
      },
    ],
  },
  {
    category: 'Naan & Roti',
    items: [
      {
        name: 'Plain Naan',
        description: 'Fresh from the tandoor',
        station: 'Grill / BBQ',
        sizes: [['Regular', 60]],
      },
      {
        name: 'Roghni Naan',
        description: 'Sesame and butter',
        station: 'Grill / BBQ',
        sizes: [['Regular', 120]],
      },
      {
        name: 'Garlic Naan',
        description: 'Garlic butter and coriander',
        station: 'Grill / BBQ',
        sizes: [['Regular', 150]],
      },
    ],
  },
  {
    category: 'Drinks',
    items: [
      {
        name: 'Mint Margarita',
        description: 'Fresh mint and lemon',
        station: 'Drinks',
        sizes: [['Regular', 450]],
      },
      {
        name: 'Sweet Lassi',
        description: 'Chilled yoghurt drink',
        station: 'Drinks',
        sizes: [['Regular', 300]],
      },
      {
        name: 'Soft Drink',
        description: 'Coke, Sprite or Fanta',
        station: 'Drinks',
        sizes: [
          ['Regular', 150],
          ['1.5 L', 350],
        ],
      },
      {
        name: 'Mineral Water',
        description: '',
        station: 'Drinks',
        sizes: [
          ['Small', 80],
          ['Large', 150],
        ],
      },
      {
        name: 'Doodh Patti Chai',
        description: 'Strong milky tea',
        station: 'Drinks',
        sizes: [['Regular', 150]],
      },
    ],
  },
  {
    category: 'Desserts',
    items: [
      {
        name: 'Kheer',
        description: 'Rice pudding with pistachio',
        station: 'Drinks',
        sizes: [['Regular', 350]],
      },
      {
        name: 'Gulab Jamun',
        description: '2 pcs, served warm',
        station: 'Drinks',
        sizes: [['Regular', 250]],
      },
    ],
  },
];

const STAFF: { name: string; username: string; role: Role; station?: (typeof STATIONS)[number] }[] = [
  { name: 'Admin', username: 'admin', role: 'ADMIN' },
  { name: 'Cashier', username: 'cashier', role: 'CASHIER' },
  { name: 'Waiter', username: 'waiter', role: 'WAITER' },
  { name: 'Grill', username: 'grill', role: 'STATION', station: 'Grill / BBQ' },
  { name: 'Karahi', username: 'karahi', role: 'STATION', station: 'Karahi & Handi' },
  { name: 'Pizza', username: 'pizza', role: 'STATION', station: 'Pizza' },
  { name: 'Drinks', username: 'drinks', role: 'STATION', station: 'Drinks' },
];

export const TABLE_COUNT = 10;

/** 128-bit random token for a table's QR code. */
export function newQrToken(): string {
  return randomBytes(16).toString('base64url');
}

// Children before parents, so foreign keys never block a delete.
const WIPE_ORDER = [
  t.auditLog,
  t.cashClosings,
  t.feedback,
  t.tableCalls,
  t.payments,
  t.discounts,
  t.orderItems,
  t.orders,
  t.devices,
  t.tableSessions,
  t.diningTables,
  t.itemSizes,
  t.menuItems,
  t.categories,
  t.staffSessions,
  t.staff,
  t.stations,
  t.settings,
];

/** Erase everything and load the demo data. After this the app matches a fresh install. */
export function seedDemo(db: Db): void {
  // Hash outside the transaction: better-sqlite3 transactions must be synchronous and short.
  const passwordHash = bcrypt.hashSync(DEMO_PASSWORD, 10);

  db.transaction((tx) => {
    for (const table of WIPE_ORDER) tx.delete(table).run();
    tx.run(sql`DELETE FROM sqlite_sequence`); // ids restart at 1, as on a fresh install

    tx.insert(t.settings)
      .values({ id: 1, restaurantName: 'Lahori Dera', googleReviewUrl: 'https://www.google.com/maps' })
      .run();

    const stationIds = new Map<string, number>();
    for (const name of STATIONS) {
      const row = tx.insert(t.stations).values({ name }).returning({ id: t.stations.id }).get();
      stationIds.set(name, row.id);
    }
    const stationId = (name: string) => {
      const sid = stationIds.get(name);
      if (sid === undefined) throw new Error(`Unknown station in seed: ${name}`);
      return sid;
    };

    MENU.forEach((cat, ci) => {
      const category = tx
        .insert(t.categories)
        .values({ name: cat.category, sortOrder: ci })
        .returning({ id: t.categories.id })
        .get();
      cat.items.forEach((item, ii) => {
        const mi = tx
          .insert(t.menuItems)
          .values({
            categoryId: category.id,
            stationId: stationId(item.station),
            name: item.name,
            description: item.description,
            sortOrder: ii,
          })
          .returning({ id: t.menuItems.id })
          .get();
        tx.insert(t.itemSizes)
          .values(item.sizes.map(([name, price], si) => ({ menuItemId: mi.id, name, price, sortOrder: si })))
          .run();
      });
    });

    for (let n = 1; n <= TABLE_COUNT; n++) {
      tx.insert(t.diningTables)
        .values({ label: `T${n}`, qrToken: newQrToken() })
        .run();
    }

    for (const s of STAFF) {
      tx.insert(t.staff)
        .values({
          name: s.name,
          username: s.username,
          passwordHash,
          role: s.role,
          stationId: s.station ? stationId(s.station) : null,
        })
        .run();
    }
  });
}

/** True when the database holds no settings row yet, i.e. it was just created. */
export function isEmpty(db: Db): boolean {
  return db.select({ id: t.settings.id }).from(t.settings).limit(1).all().length === 0;
}
