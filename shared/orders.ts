// Order input shared by the customer cart, the counter's order screen and the API.
// Only ids, quantities and notes: prices never come from the client (FR-4).
import { z } from 'zod';
import { MAX_LINES, MAX_NOTE, MAX_QTY } from './limits.js';

export { MAX_LINES, MAX_NOTE, MAX_QTY };

export const orderLineInput = z.object({
  sizeId: z.number().int().positive(),
  qty: z.number().int().min(1).max(MAX_QTY),
  note: z.string().trim().max(MAX_NOTE).default(''),
});
export type OrderLineInput = z.input<typeof orderLineInput>;

export const orderLinesInput = z.array(orderLineInput).min(1, 'Add at least one item').max(MAX_LINES);
