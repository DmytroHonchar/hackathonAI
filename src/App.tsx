import { BrowserRouter, Routes, Route, Outlet } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import Nav from './components/Nav';
import Landing from './pages/Landing';
import Concierge from './pages/Concierge';
import Browse from './pages/Browse';
import ProviderDetail from './pages/ProviderDetail';
import Bookings from './pages/Bookings';
import BookingDetail from './pages/BookingDetail';
import Login from './pages/Login';
import Settings from './pages/Settings';

function WithNav() {
  const { user } = useAuth();
  return (
    <>
      <Nav />
      {/* pad for the mobile bottom tab bar */}
      <div className="pb-16 md:pb-0">
        <Outlet key={user?.id ?? 'visitor'} />
      </div>
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route element={<WithNav />}>
              <Route path="/app" element={<Concierge />} />
              <Route path="/browse" element={<Browse />} />
              <Route path="/provider/:id" element={<ProviderDetail />} />
              <Route path="/bookings" element={<Bookings />} />
              <Route path="/bookings/:id" element={<BookingDetail />} />
              <Route path="/settings" element={<Settings />} />
            </Route>
          </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
