import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { CustomerApp } from './customer/CustomerApp';

// Staff screens are a separate download; customer phones on weak Wi-Fi only fetch their own screens.
const StaffApp = lazy(() => import('./staff/StaffApp'));

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Customers: no login, no staff session check. */}
        <Route path="/t/:token" element={<CustomerApp />} />
        <Route
          path="*"
          element={
            <Suspense fallback={<p className="p-8 text-center text-stone-500">Loading…</p>}>
              <StaffApp />
            </Suspense>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
