import { LayoutDashboard, MessageCircle, Package, Settings, ShoppingBag, Sparkles } from 'lucide-react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { StoreProvider } from './context/StoreContext';
import { LoginPage } from './pages/LoginPage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { SignupPage } from './pages/SignupPage';

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route element={<ProtectedRoute />}>
        {/* StoreProvider only mounts for logged-in merchants, so /api/stores is never hit while logged out. */}
        <Route
          path="/app"
          element={
            <StoreProvider>
              <AppLayout />
            </StoreProvider>
          }
        >
          <Route index element={<PlaceholderPage title="Overview" description="Sales and chat activity at a glance." icon={LayoutDashboard} />} />
          <Route path="products" element={<PlaceholderPage title="Products" description="Add and edit the items your bot sells." icon={Package} />} />
          <Route path="orders" element={<PlaceholderPage title="Orders" description="See and manage orders placed in chat." icon={ShoppingBag} />} />
          <Route path="conversations" element={<PlaceholderPage title="Conversations" description="Read what customers are asking your bot." icon={MessageCircle} />} />
          <Route path="playground" element={<PlaceholderPage title="Playground" description="Chat with your bot to try it out before customers do." icon={Sparkles} />} />
          <Route path="settings" element={<PlaceholderPage title="Settings" description="Store details, bot personality and Telegram connection." icon={Settings} />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/app" replace />} />
    </Routes>
  );
}
