// Cart kept in the browser. Totals use the same money helpers as the server (FR-3), but the server
// still prices the order itself and ignores anything the phone says about prices (FR-4).
import { useEffect, useState } from 'react';
import { lineTotal, sum } from '../../../shared/money';
import { MAX_LINES, MAX_NOTE, MAX_QTY } from '../../../shared/orders';
import type { MenuView } from '../../../shared/views';

export { MAX_LINES, MAX_NOTE, MAX_QTY };

export interface CartLine {
  sizeId: number;
  qty: number;
  note: string;
}

export interface PricedCartLine extends CartLine {
  itemName: string;
  sizeName: string;
  showSize: boolean;
  unitPrice: number;
  total: number;
  soldOut: boolean;
}

/** Joins cart lines with today's menu. Lines whose size vanished from the menu are dropped. */
export function priceCart(
  menu: MenuView | null,
  lines: CartLine[],
): { lines: PricedCartLine[]; total: number } {
  if (!menu) return { lines: [], total: 0 };
  const out: PricedCartLine[] = [];
  for (const l of lines) {
    const item = menu.items.find((i) => i.sizes.some((s) => s.id === l.sizeId));
    const size = item?.sizes.find((s) => s.id === l.sizeId);
    if (!item || !size) continue;
    out.push({
      ...l,
      itemName: item.name,
      sizeName: size.name,
      showSize: item.sizes.length > 1,
      unitPrice: size.price,
      total: lineTotal(size.price, l.qty),
      soldOut: item.soldOut,
    });
  }
  return { lines: out, total: sum(out.map((l) => l.total)) };
}

export function useCart(storageKey: string | null) {
  const [lines, setLines] = useState<CartLine[]>(() => {
    if (!storageKey) return [];
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey) ?? '[]') as unknown;
      return Array.isArray(raw) ? (raw as CartLine[]).filter((l) => Number.isInteger(l.sizeId)) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (storageKey) localStorage.setItem(storageKey, JSON.stringify(lines));
  }, [storageKey, lines]);

  return {
    lines,
    count: lines.reduce((n, l) => n + l.qty, 0),
    add(sizeId: number, qty = 1) {
      setLines((ls) => {
        const found = ls.find((l) => l.sizeId === sizeId && l.note === '');
        if (found) return ls.map((l) => (l === found ? { ...l, qty: Math.min(MAX_QTY, l.qty + qty) } : l));
        if (ls.length >= MAX_LINES) return ls;
        return [...ls, { sizeId, qty: Math.min(MAX_QTY, qty), note: '' }];
      });
    },
    setQty(index: number, qty: number) {
      setLines((ls) =>
        qty <= 0
          ? ls.filter((_, i) => i !== index)
          : ls.map((l, i) => (i === index ? { ...l, qty: Math.min(MAX_QTY, qty) } : l)),
      );
    },
    setNote(index: number, note: string) {
      setLines((ls) => ls.map((l, i) => (i === index ? { ...l, note: note.slice(0, MAX_NOTE) } : l)));
    },
    remove(index: number) {
      setLines((ls) => ls.filter((_, i) => i !== index));
    },
    clear() {
      setLines([]);
    },
  };
}

export type Cart = ReturnType<typeof useCart>;

/** What is sent to the server: sizes, quantities and notes only, never prices. */
export const orderPayload = (lines: CartLine[]) =>
  lines.map((l) => ({ sizeId: l.sizeId, qty: l.qty, note: l.note.trim() }));
