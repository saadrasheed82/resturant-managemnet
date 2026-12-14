// All staff screens, loaded as their own chunk so customer phones never download them (NFR-6).
import { Navigate, Route, Routes } from 'react-router';
import { AuthProvider, RequireRole } from './auth';
import { LoginPage } from './LoginPage';
import { CounterPage } from './CounterPage';
import { StationPage } from './StationPage';
import { AdminPage } from '../admin/AdminPage';

export default function StaffApp() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/counter"
          element={
            <RequireRole roles={['COUNTER', 'ADMIN']}>
              <CounterPage />
            </RequireRole>
          }
        />
        {/* Old bookmarks from before waiter and cashier became one Counter screen (D-16). */}
        <Route path="/waiter" element={<Navigate to="/counter" replace />} />
        <Route path="/cashier" element={<Navigate to="/counter" replace />} />
        <Route
          path="/station"
          element={
            <RequireRole roles={['STATION']}>
              <StationPage />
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
