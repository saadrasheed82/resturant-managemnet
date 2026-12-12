import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider, RequireRole } from './staff/auth';
import { LoginPage } from './staff/LoginPage';
import { WaiterPage } from './staff/WaiterPage';
import { StationPage } from './staff/StationPage';
import { CashierPage } from './staff/CashierPage';
import { AdminPage } from './admin/AdminPage';
import { CustomerApp } from './customer/CustomerApp';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Customers: no login, no staff session check. */}
        <Route path="/t/:token" element={<CustomerApp />} />
        <Route
          path="*"
          element={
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
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
