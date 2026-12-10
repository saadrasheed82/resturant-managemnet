import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider, RequireRole } from './staff/auth';
import { LoginPage } from './staff/LoginPage';
import { StaffLayout } from './staff/StaffLayout';

// Role screens are placeholders until M2 fills them in.
const Placeholder = ({ title }: { title: string }) => (
  <StaffLayout title={title}>
    <p className="text-stone-500">Coming in the next milestone.</p>
  </StaffLayout>
);

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/waiter"
            element={
              <RequireRole roles={['WAITER', 'ADMIN']}>
                <Placeholder title="Waiter" />
              </RequireRole>
            }
          />
          <Route
            path="/station"
            element={
              <RequireRole roles={['STATION']}>
                <Placeholder title="Station" />
              </RequireRole>
            }
          />
          <Route
            path="/cashier"
            element={
              <RequireRole roles={['CASHIER', 'ADMIN']}>
                <Placeholder title="Cashier" />
              </RequireRole>
            }
          />
          <Route
            path="/admin"
            element={
              <RequireRole roles={['ADMIN']}>
                <Placeholder title="Admin" />
              </RequireRole>
            }
          />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
