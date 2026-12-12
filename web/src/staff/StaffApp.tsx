// All staff screens, loaded as their own chunk so customer phones never download them (NFR-6).
import { Navigate, Route, Routes } from 'react-router';
import { AuthProvider, RequireRole } from './auth';
import { LoginPage } from './LoginPage';
import { WaiterPage } from './WaiterPage';
import { StationPage } from './StationPage';
import { CashierPage } from './CashierPage';
import { AdminPage } from '../admin/AdminPage';

export default function StaffApp() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/waiter"
          element={
            <RequireRole roles={['WAITER', 'CASHIER', 'ADMIN']}>
              <WaiterPage />
            </RequireRole>
          }
        />
        <Route
          path="/station"
          element={
            <RequireRole roles={['STATION']}>
              <StationPage />
            </RequireRole>
          }
        />
        <Route
          path="/cashier"
          element={
            <RequireRole roles={['CASHIER', 'ADMIN']}>
              <CashierPage />
            </RequireRole>
          }
        />
        <Route
          path="/admin"
          element={
            <RequireRole roles={['ADMIN']}>
              <AdminPage />
            </RequireRole>
          }
        />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </AuthProvider>
  );
}
