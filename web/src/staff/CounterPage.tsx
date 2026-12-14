// Counter (D-16): one screen for the front of house. New orders arrive here, the counter confirms
// them and they go to the stations; ready food is served from here; bills are paid here.
import { useCallback, useState } from 'react';
import { api } from '../lib/api';
import { useLive, useLoad } from '../lib/live';
import { OfflineBanner, Tabs } from '../ui';
import { StaffLayout } from './StaffLayout';
import { IconCloche } from '../icons';
import { CallList, PendingList, ReadyList, StaffOrder } from './CounterOrders';
import { BillsBoard, CashClosing, SoldOut } from './CounterBills';
import type {
  BillView,
  CallView,
  PendingOrderView,
  ReadyItemView,
  TableSummaryView,
} from '../../../shared/views';

type Tab = 'confirm' | 'ready' | 'calls' | 'bills' | 'order' | 'cash' | 'soldout';

export function CounterPage() {
  const [tab, setTab] = useState<Tab>('confirm');
  const pending = useLoad(() => api<PendingOrderView[]>('/api/counter/pending'));
  const ready = useLoad(() => api<ReadyItemView[]>('/api/counter/ready'));
  const calls = useLoad(() => api<CallView[]>('/api/calls'));
  const tables = useLoad(() => api<TableSummaryView[]>('/api/tables'));
  const [sessionId, setSessionId] = useState<number | null>(null);
  const bill = useLoad(
    () => (sessionId ? api<BillView>(`/api/sessions/${sessionId}/bill`) : Promise.resolve(null)),
    [sessionId],
  );
  const [p, r, c, t, b] = [pending.reload, ready.reload, calls.reload, tables.reload, bill.reload];
  const refreshAll = useCallback(() => {
    void p();
    void r();
    void c();
    void t();
    void b();
  }, [p, r, c, t, b]);
  const connected = useLive(refreshAll);
  const billRequests = tables.data?.filter((x) => x.sessionId && x.billRequested).length;

  return (
    <StaffLayout title="Counter" icon={<IconCloche size={24} />} lead={['orders, tables and', 'bills']}>
      <OfflineBanner connected={connected} />
      <Tabs
        active={tab}
        onChange={setTab}
        tabs={[
          { key: 'confirm', label: 'Confirm', count: pending.data?.length },
          { key: 'ready', label: 'Ready to serve', count: ready.data?.length },
          { key: 'calls', label: 'Table calls', count: calls.data?.length },
          { key: 'bills', label: 'Tables & bills', count: billRequests },
          { key: 'order', label: 'New order' },
          { key: 'cash', label: 'Cash closing' },
          { key: 'soldout', label: 'Sold out' },
        ]}
      />
      {tab === 'confirm' && (
        <PendingList orders={pending.data} error={pending.error} onChanged={refreshAll} />
      )}
      {tab === 'ready' && <ReadyList items={ready.data} error={ready.error} onChanged={refreshAll} />}
      {tab === 'calls' && <CallList calls={calls.data} error={calls.error} onChanged={refreshAll} />}
      {tab === 'bills' && (
        <BillsBoard
          tables={tables.data}
          tablesError={tables.error}
          sessionId={sessionId}
          onSelect={setSessionId}
          bill={bill.data}
          billError={bill.error}
          onChanged={refreshAll}
        />
      )}
      {tab === 'order' && <StaffOrder onPlaced={refreshAll} />}
      {tab === 'cash' && <CashClosing />}
      {tab === 'soldout' && <SoldOut />}
    </StaffLayout>
  );
}
