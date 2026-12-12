// Admin home: one screen with sections. Admins can also open the Waiter and Cashier screens.
import { useState } from 'react';
import { api } from '../lib/api';
import { useLoad } from '../lib/live';
import { Tabs } from '../ui';
import { StaffLayout } from '../staff/StaffLayout';
import { IconDashboard } from '../icons';
import { MenuAdmin } from './MenuAdmin';
import { TablesAdmin } from './TablesAdmin';
import { StaffAdmin } from './StaffAdmin';
import { AuditLog, DailyReport, FeedbackList, SettingsAdmin } from './Reports';
import type { SettingsView } from '../../../shared/views';

type Section = 'report' | 'menu' | 'tables' | 'staff' | 'settings' | 'audit' | 'feedback';

export function AdminPage() {
  const [section, setSection] = useState<Section>('report');
  const settings = useLoad(() => api<SettingsView>('/api/admin/settings'));
  return (
    <StaffLayout title="Admin" icon={<IconDashboard size={24} />} lead={['menu, team and', 'sales']}>
      <Tabs
        active={section}
        onChange={setSection}
        tabs={[
          { key: 'report', label: 'Daily report' },
          { key: 'menu', label: 'Menu' },
          { key: 'tables', label: 'Tables & QR' },
          { key: 'staff', label: 'Staff' },
          { key: 'settings', label: 'Settings' },
          { key: 'audit', label: 'Audit log' },
          { key: 'feedback', label: 'Feedback' },
        ]}
      />
      {section === 'report' && <DailyReport />}
      {section === 'menu' && <MenuAdmin />}
      {section === 'tables' && <TablesAdmin restaurantName={settings.data?.restaurantName ?? ''} />}
      {section === 'staff' && <StaffAdmin />}
      {section === 'settings' && <SettingsAdmin onSaved={() => void settings.reload()} />}
      {section === 'audit' && <AuditLog />}
      {section === 'feedback' && <FeedbackList />}
    </StaffLayout>
  );
}
