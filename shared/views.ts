// Shapes the API returns, shared by server and web app.
import type { CallType, DiscountKind, ItemStatus, OrderStatus, PaymentMethod, Role } from './enums.js';

export interface Branding {
  restaurantName: string;
  logoUrl: string | null;
  accentColor: string;
  googleReviewUrl: string | null;
}

export interface MenuSize {
  id: number;
  name: string;
  price: number;
}
export interface MenuItemView {
  id: number;
  categoryId: number;
  name: string;
  description: string;
  imageUrl: string | null;
  soldOut: boolean;
  sizes: MenuSize[];
}
export interface MenuView {
  branding: Branding;
  categories: { id: number; name: string }[];
  items: MenuItemView[];
}

export interface BillLineView {
  id: number;
  name: string;
  size: string;
  qty: number;
  unitPrice: number;
  note: string;
  status: ItemStatus;
  lineTotal: number;
  discount: number;
  net: number;
  cancelReason: string | null;
}

export interface BillView {
  sessionId: number;
  tableId: number;
  tableLabel: string;
  status: 'OPEN' | 'CLOSED';
  openedAt: number;
  closedAt: number | null;
  restaurantName: string;
  lines: BillLineView[];
  discounts: {
    id: number;
    orderItemId: number | null;
    kind: DiscountKind;
    value: number;
    amount: number;
    reason: string;
    staffName: string;
  }[];
  subtotal: number;
  discountTotal: number;
  total: number;
  unservedCount: number;
  pendingOrders: number;
  payment: { billNo: number; method: PaymentMethod; total: number; paidAt: number } | null;
}

export interface OrderItemView {
  id: number;
  name: string;
  size: string;
  qty: number;
  unitPrice: number;
  note: string;
  status: ItemStatus;
}

export interface CustomerOrderView {
  id: number;
  status: OrderStatus;
  mine: boolean;
  byStaff: boolean;
  rejectReason: string | null;
  createdAt: number;
  items: OrderItemView[];
}

export interface CustomerSessionView {
  table: { id: number; label: string };
  /** null until someone at the table places the first order */
  session: { id: number; status: 'OPEN' | 'CLOSED' } | null;
  trusted: boolean;
  orders: CustomerOrderView[];
  bill: BillView | null;
  openCalls: CallType[];
  feedbackGiven: boolean;
  branding: Branding;
}

export interface PendingOrderView {
  id: number;
  tableId: number;
  tableLabel: string;
  createdAt: number;
  items: OrderItemView[];
  total: number;
}

export interface ReadyItemView {
  id: number;
  tableId: number;
  tableLabel: string;
  name: string;
  size: string;
  qty: number;
  note: string;
  readyAt: number;
  stationName: string;
}

export interface CallView {
  id: number;
  tableId: number;
  tableLabel: string;
  type: CallType;
  createdAt: number;
}

export interface StationItemView {
  id: number;
  orderId: number;
  tableLabel: string;
  name: string;
  size: string;
  qty: number;
  note: string;
  status: 'NEW' | 'PREPARING';
  sentAt: number;
}
export interface StationView {
  station: { id: number; name: string; delayMinutes: number };
  serverTime: number;
  items: StationItemView[];
}

export interface TableSummaryView {
  tableId: number;
  label: string;
  sessionId: number | null;
  openedAt: number | null;
  total: number;
  itemCount: number;
  unservedCount: number;
  pendingOrders: number;
  billRequested: boolean;
  waiterCalled: boolean;
}

export interface CashSummaryView {
  businessDate: string;
  billCount: number;
  expectedCash: number;
  cardTotal: number;
  closing: {
    countedCash: number;
    expectedCash: number;
    difference: number;
    note: string;
    staffName: string;
    at: number;
  } | null;
}

export interface DailyReportView {
  businessDate: string;
  billCount: number;
  total: number;
  cash: number;
  card: number;
  subtotal: number;
  discountTotal: number;
  cancelled: { count: number; value: number };
  bestSellers: { name: string; qty: number; revenue: number }[];
  bills: { billNo: number; sessionId: number; total: number; method: PaymentMethod; paidAt: number }[];
}

export interface AdminMenuView {
  stations: { id: number; name: string; delayMinutes: number; active: boolean }[];
  categories: { id: number; name: string; sortOrder: number; active: boolean }[];
  items: {
    id: number;
    categoryId: number;
    stationId: number;
    name: string;
    description: string;
    imageUrl: string | null;
    soldOut: boolean;
    active: boolean;
    sortOrder: number;
    sizes: { id: number; name: string; price: number; active: boolean }[];
  }[];
}

export interface AdminTableView {
  id: number;
  label: string;
  qrToken: string;
  active: boolean;
  open: boolean;
}

export interface AdminStaffView {
  id: number;
  name: string;
  username: string;
  role: Role;
  stationId: number | null;
  active: boolean;
}

export interface AuditRowView {
  id: number;
  at: number;
  staffName: string | null;
  action: string;
  entity: string;
  entityId: number | null;
  details: Record<string, unknown> | null;
}

export interface FeedbackView {
  id: number;
  rating: number;
  comment: string;
  tableLabel: string;
  createdAt: number;
}

export interface SettingsView extends Branding {
  businessDayCutoff: string;
  demoMode: boolean;
}
