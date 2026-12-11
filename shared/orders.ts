// Order input shared by the customer cart, the waiter's order screen and the API.
// Only ids, quantities and notes: prices never come from the client (FR-4).
import { z } from 'zod';

export const MAX_QTY = 20;
export const MAX_LINES = 50;
export const MAX_NOTE = 140;

export const orderLineInput = z.object({
  sizeId: z.number().int().positive(),
  qty: z.number().int().min(1).max(MAX_QTY),
  note: z.string().trim().max(MAX_NOTE).default(''),
});
export type OrderLineInput = z.input<typeof orderLineInput>;

export const orderLinesInput = z.array(orderLineInput).min(1, 'Add at least one item').max(MAX_LINES);
