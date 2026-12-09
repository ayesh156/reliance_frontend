import React, { useEffect } from 'react';
import './index.css';
import { BrowserRouter, Routes, Route, useLocation, Navigate } from 'react-router-dom';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { NotificationProvider } from './contexts/NotificationContext';
import { Layout } from './components/Layout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { TooltipProvider } from './components/ui/tooltip';
import { OfflineSentinel } from './components/common/OfflineSentinel';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { useVersionCheck } from './hooks/useVersionCheck';
import { getFirstAllowedRoute } from './utils/navigation';
import { lazyWithRetry } from './utils/lazyWithRetry';

// Lightweight Eager Shell / Auth Pages
import { Login } from './pages/Login';
import { StorefrontLayout } from './components/storefront/StorefrontLayout';

// Lazy-Loaded Route Chunks (with automatic ChunkLoadError recovery)
const AttributesPage = lazyWithRetry(() => import('./pages/AttributesPage').then((m) => ({ default: m.AttributesPage })));
const Products = lazyWithRetry(() => import('./pages/Products').then((m) => ({ default: m.Products })));
const ProductFormPage = lazyWithRetry(() => import('./pages/ProductFormPage').then((m) => ({ default: m.ProductFormPage })));
const Settings = lazyWithRetry(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const RawMaterialShopsPage = lazyWithRetry(() => import('./pages/RawMaterialShopsPage').then((m) => ({ default: m.RawMaterialShopsPage })));
const RawMaterialItemsPage = lazyWithRetry(() => import('./pages/RawMaterialItemsPage').then((m) => ({ default: m.RawMaterialItemsPage })));
const CustomersPage = lazyWithRetry(() => import('./pages/CustomersPage').then((m) => ({ default: m.CustomersPage })));
const QuickInvoicePage = lazyWithRetry(() => import('./pages/QuickInvoicePage').then((m) => ({ default: m.QuickInvoicePage })));
const InvoicesPage = lazyWithRetry(() => import('./pages/InvoicesPage').then((m) => ({ default: m.InvoicesPage })));
const OrdersPage = lazyWithRetry(() => import('./pages/OrdersPage').then((m) => ({ default: m.OrdersPage })));
const OrderCreatePage = lazyWithRetry(() => import('./pages/OrderCreatePage').then((m) => ({ default: m.OrderCreatePage })));
const BuyRawMaterialsPage = lazyWithRetry(() => import('./pages/BuyRawMaterialsPage').then((m) => ({ default: m.BuyRawMaterialsPage })));
const BuyRawMaterialFormPage = lazyWithRetry(() => import('./pages/BuyRawMaterialFormPage'));
const CuttingListPage = lazyWithRetry(() => import('./pages/CuttingListPage').then((m) => ({ default: m.CuttingListPage })));
const LinePage = lazyWithRetry(() => import('./pages/LinePage').then((m) => ({ default: m.LinePage })));
const WashPage = lazyWithRetry(() => import('./pages/WashPage').then((m) => ({ default: m.WashPage })));
const FinishingPage = lazyWithRetry(() => import('./pages/FinishingPage').then((m) => ({ default: m.FinishingPage })));
const ExpensesPage = lazyWithRetry(() => import('./pages/ExpensesPage').then((m) => ({ default: m.ExpensesPage })));
const ReportsPage = lazyWithRetry(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const ChequesPage = lazyWithRetry(() => import('./pages/ChequesPage').then((m) => ({ default: m.ChequesPage })));
const Dashboard = lazyWithRetry(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));

// Lazy-Loaded Luxury Fashion Storefront Suite
const HomePage = lazyWithRetry(() => import('./pages/storefront/HomePage').then((m) => ({ default: m.HomePage })));
const ShopPage = lazyWithRetry(() => import('./pages/storefront/ShopPage').then((m) => ({ default: m.ShopPage })));
const AboutPage = lazyWithRetry(() => import('./pages/storefront/AboutPage').then((m) => ({ default: m.AboutPage })));
const ContactPage = lazyWithRetry(() => import('./pages/storefront/ContactPage').then((m) => ({ default: m.ContactPage })));
const ProductDetailPage = lazyWithRetry(() => import('./pages/storefront/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage })));

/**
 * Theme-aware ToastContainer with explicit `pointer-events: auto` so toast & cheque
 * notifications remain interactive even while a Radix Dialog locks `document.body`.
 */
function ThemedToastContainer() {
  const { resolvedTheme } = useTheme();
  return (
    <ToastContainer
      position="top-right"
      autoClose={3000}
      limit={3}
      hideProgressBar={false}
      newestOnTop
      closeOnClick
      rtl={false}
      pauseOnFocusLoss
      draggable
      pauseOnHover
      theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
      className="!z-[99999] !top-16 sm:!top-4 !right-3 sm:!right-4 !left-3 sm:!left-auto !w-auto max-w-[calc(100vw-24px)] pointer-events-auto"
      toastClassName="!w-full sm:!w-auto max-w-[calc(100vw-24px)] sm:max-w-md !rounded-xl pointer-events-auto"
      style={{ zIndex: 99999, pointerEvents: 'auto' }}
    />
  );
}

const RouteLoadingFallback = () => (
  <div className="min-h-screen bg-[#f8f8f6] dark:bg-[#09090b] flex items-center justify-center">
    <div className="flex flex-col items-center gap-3">
      <div className="size-8 rounded-full border-2 border-emerald-500/20 border-t-emerald-500 animate-spin" />
      <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Loading...</span>
    </div>
  </div>
);

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname]);
  return null;
}

function SystemLandingRedirect() {
  const { user } = useAuth();
  const lastActiveRoute = typeof window !== 'undefined' ? localStorage.getItem('reliance_last_active_route') : null;
  if (lastActiveRoute && lastActiveRoute.startsWith('/system') && lastActiveRoute !== '/system') {
    return <Navigate to={lastActiveRoute} replace />;
  }
  return <Navigate to={getFirstAllowedRoute(user)} replace />;
}

/**
 * PWA Resilience & Route Restoration Sentinel:
 * Tracks user's exact back-office location (pathname + query params) so reloads,
 * app backgrounding, or device switches instantly restore where they left off.
 */
function RouteTracker() {
  const location = useLocation();
  const { isAuthenticated } = useAuth();

  useEffect(() => {
    if (isAuthenticated && location.pathname.startsWith('/system')) {
      const fullPath = location.pathname + location.search;
      localStorage.setItem('reliance_last_active_route', fullPath);
    }
  }, [location, isAuthenticated]);

  return null;
}

function QuickInvoiceRouteWrapper() {
  const { user, hasPermission } = useAuth();
  if (user && user.role === 'STAFF' && !hasPermission('pos')) {
    return <Navigate to={getFirstAllowedRoute(user)} replace />;
  }
  return (
    <ProtectedRoute requiredPermission="pos">
      <AdminPage>
        <QuickInvoicePage />
      </AdminPage>
    </ProtectedRoute>
  );
}

function AdminPage({ children }: { children: React.ReactNode }) {
  return <Layout>{children}</Layout>;
}

export function App() {
  useVersionCheck();

  return (
    <ThemeProvider>
      <AuthProvider>
        <NotificationProvider>
          <TooltipProvider delayDuration={150}>
          <OfflineSentinel />
          <ThemedToastContainer />
          <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <ScrollToTop />
            <RouteTracker />
            <ErrorBoundary>
              <React.Suspense fallback={<RouteLoadingFallback />}>
                <Routes>
              {/* ── Public Luxury Storefront Routes - Zero Auth Required ── */}
              <Route
                path="/"
                element={
                  <StorefrontLayout>
                    <HomePage />
                  </StorefrontLayout>
                }
              />
              <Route
                path="/shop"
                element={
                  <StorefrontLayout>
                    <ShopPage />
                  </StorefrontLayout>
                }
              />
              <Route
                path="/about"
                element={
                  <StorefrontLayout>
                    <AboutPage />
                  </StorefrontLayout>
                }
              />
              <Route
                path="/contact"
                element={
                  <StorefrontLayout>
                    <ContactPage />
                  </StorefrontLayout>
                }
              />
              <Route
                path="/product/:id"
                element={
                  <StorefrontLayout>
                    <ProductDetailPage />
                  </StorefrontLayout>
                }
              />
              <Route
                path="/shop/product/:id"
                element={
                  <StorefrontLayout>
                    <ProductDetailPage />
                  </StorefrontLayout>
                }
              />

              {/* ── Auth Portal ── */}
              <Route path="/login" element={<Login />} />

              {/* ── Legacy Direct Navigation Shortcuts (Prevent Root Hijack) ── */}
              <Route path="/dashboard" element={<Navigate to="/system/invoices" replace />} />
              <Route path="/invoices" element={<Navigate to="/system/invoices" replace />} />
              <Route path="/products" element={<Navigate to="/system/products" replace />} />
              <Route path="/products/new" element={<Navigate to="/system/products/new" replace />} />
              <Route path="/cutting" element={<Navigate to="/system/cutting" replace />} />
              <Route path="/cutting-table" element={<Navigate to="/system/cutting" replace />} />

              {/* ── Admin Back-Office (/system/*) ── */}
              {/* Default Dynamic Landing Page: Smart redirection based on user permissions */}
              <Route
                path="/system"
                element={<SystemLandingRedirect />}
              />
              <Route
                path="/system/dashboard"
                element={
                  <ProtectedRoute requiredRole={['ADMIN', 'STAFF', 'CASHIER']}>
                    <AdminPage>
                      <Dashboard />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              <Route
                path="/system/products"
                element={
                  <ProtectedRoute requiredPermission="products">
                    <AdminPage>
                      <Products />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              <Route
                path="/system/products/new"
                element={
                  <ProtectedRoute requiredPermission="products" requiredRole={['ADMIN', 'STAFF']}>
                    <AdminPage>
                      <ProductFormPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/system/products/:id/edit"
                element={
                  <ProtectedRoute requiredPermission="products" requiredRole={['ADMIN', 'STAFF']}>
                    <AdminPage>
                      <ProductFormPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/system/products/edit/:id"
                element={
                  <ProtectedRoute requiredPermission="products" requiredRole={['ADMIN', 'STAFF']}>
                    <AdminPage>
                      <ProductFormPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              <Route
                path="/system/attributes"
                element={
                  <ProtectedRoute requiredPermission="products" requiredRole="STAFF">
                    <AdminPage>
                      <AttributesPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              <Route
                path="/system/customers"
                element={
                  <ProtectedRoute requiredPermission="customers">
                    <AdminPage>
                      <CustomersPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* Quick Invoice / POS Cashier Terminal Route */}
              <Route
                path="/system/quick-invoice"
                element={<QuickInvoiceRouteWrapper />}
              />

              {/* Legacy Quick Checkout Alias (Preserves Existing Bookmarks & Links) */}
              <Route
                path="/system/quick-checkout"
                element={<QuickInvoiceRouteWrapper />}
              />

              {/* Invoices & Sales Ledger Management Route */}
              <Route
                path="/system/invoices"
                element={
                  <ProtectedRoute requiredPermission="invoices">
                    <AdminPage>
                      <InvoicesPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/system/sales-invoices"
                element={
                  <ProtectedRoute requiredPermission="invoices">
                    <AdminPage>
                      <InvoicesPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* Presales Orders Management Route */}
              <Route
                path="/system/orders"
                element={
                  <ProtectedRoute requiredPermission="orders">
                    <AdminPage>
                      <OrdersPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* Presales Order Creation Route */}
              <Route
                path="/system/orders/new"
                element={
                  <ProtectedRoute requiredPermission="orders">
                    <AdminPage>
                      <OrderCreatePage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* Direct Root Shortcuts for Orders */}
              <Route path="/orders" element={<Navigate to="/system/orders" replace />} />
              <Route path="/orders/new" element={<Navigate to="/system/orders/new" replace />} />

              {/* Garment Cutting & Production Routes */}
              <Route
                path="/system/cutting"
                element={
                  <ProtectedRoute requiredPermission="cutting" requiredRole={['ADMIN', 'STAFF']}>
                    <AdminPage>
                      <CuttingListPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/system/cutting-table"
                element={
                  <ProtectedRoute requiredPermission="cutting" requiredRole={['ADMIN', 'STAFF']}>
                    <AdminPage>
                      <CuttingListPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/system/cutting/new"
                element={<Navigate to="/system/cutting" replace />}
              />
              <Route
                path="/system/cutting/edit/:id"
                element={<Navigate to="/system/cutting" replace />}
              />

              {/* Legacy /system/production Redirect & Aliasing (Preserves Existing Bookmarks & Links) */}
              <Route
                path="/system/production"
                element={<Navigate to="/system/cutting" replace />}
              />
              <Route
                path="/system/production/new"
                element={<Navigate to="/system/cutting" replace />}
              />
              <Route
                path="/system/production/edit/:id"
                element={<Navigate to="/system/cutting" replace />}
              />

              {/* Direct Root Shortcuts for Cutting */}
              <Route path="/cutting" element={<Navigate to="/system/cutting" replace />} />
              <Route path="/production" element={<Navigate to="/system/cutting" replace />} />

              {/* Direct Root Shortcuts for Sewing Line */}
              <Route path="/line" element={<Navigate to="/system/line" replace />} />

              {/* Sewing Line Stage Route */}
              <Route
                path="/system/line"
                element={
                  <ProtectedRoute requiredPermission="line" requiredRole={['ADMIN', 'STAFF']}>
                    <AdminPage>
                      <LinePage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* Direct Root Shortcuts for Wash */}
              <Route path="/wash" element={<Navigate to="/system/wash" replace />} />

              {/* Garment Wash Stage & Sellable Stock Sync */}
              <Route
                path="/system/wash"
                element={
                  <ProtectedRoute requiredPermission="wash" requiredRole={['ADMIN', 'STAFF']}>
                    <AdminPage>
                      <WashPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* Direct Root Shortcuts for Finishing */}
              <Route path="/finishing" element={<Navigate to="/system/finishing" replace />} />

              {/* Finishing Stage (Iron & Pack) */}
              <Route
                path="/system/finishing"
                element={
                  <ProtectedRoute requiredPermission="finishing" requiredRole={['ADMIN', 'STAFF']}>
                    <AdminPage>
                      <FinishingPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* Raw Material Stock Purchases Route */}
              <Route
                path="/system/buy-raw-materials"
                element={
                  <ProtectedRoute requiredPermission="materials" requiredRole="ADMIN">
                    <AdminPage>
                      <BuyRawMaterialsPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* Dedicated New Stock Purchase Form Page */}
              <Route
                path="/system/buy-raw-materials/new"
                element={
                  <ProtectedRoute requiredPermission="materials" requiredRole="ADMIN">
                    <AdminPage>
                      <BuyRawMaterialFormPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* Raw Material Suppliers Route with full /system path */}
              <Route
                path="/system/raw-material-shops"
                element={
                  <ProtectedRoute requiredPermission="materials" requiredRole="ADMIN">
                    <AdminPage>
                      <RawMaterialShopsPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* Raw Material Inventory Items Directory Route */}
              <Route
                path="/system/raw-material-items"
                element={
                  <ProtectedRoute requiredPermission="materials" requiredRole="ADMIN">
                    <AdminPage>
                      <RawMaterialItemsPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* Customer Cheques & Returns Management Route */}
              <Route
                path="/system/cheques"
                element={
                  <ProtectedRoute requiredRole={['SUPER_ADMIN', 'ADMIN', 'STAFF', 'CASHIER', 'REP']}>
                    <AdminPage>
                      <ChequesPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />
              <Route path="/cheques" element={<Navigate to="/system/cheques" replace />} />

              {/* Raw Material Purchase Order Edit Route */}
              <Route
                path="/system/buy-raw-materials/edit/:id"
                element={
                  <ProtectedRoute requiredPermission="materials" requiredRole="ADMIN">
                    <AdminPage>
                      <BuyRawMaterialFormPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* Dedicated Expense & Payment Management Module */}
              <Route
                path="/system/expenses"
                element={
                  <ProtectedRoute requiredPermission="expenses" requiredRole={['ADMIN', 'STAFF']}>
                    <AdminPage>
                      <ExpensesPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />
              <Route path="/expenses" element={<Navigate to="/system/expenses" replace />} />

              {/* Enterprise Reports & Analytics Route */}
              <Route
                path="/system/reports"
                element={
                  <ProtectedRoute requiredPermission="reports" requiredRole={['ADMIN', 'STAFF']}>
                    <AdminPage>
                      <ReportsPage />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              <Route
                path="/system/materials"
                element={<Navigate to="/system/buy-raw-materials" replace />}
              />

              <Route
                path="/system/settings"
                element={
                  <ProtectedRoute requiredPermission="settings" requiredRole={['ADMIN', 'STAFF']}>
                    <AdminPage>
                      <Settings />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* Explicit Admin-Only User Management Route */}
              <Route
                path="/system/settings/users"
                element={
                  <ProtectedRoute requiredRole="ADMIN">
                    <AdminPage>
                      <Settings />
                    </AdminPage>
                  </ProtectedRoute>
                }
              />

              {/* ── Catch-all Fallbacks ── */}
              {/* Unknown back-office subroutes redirect directly to the default landing page (/system/invoices) */}
              <Route path="/system/*" element={<SystemLandingRedirect />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </React.Suspense>
            </ErrorBoundary>
          </BrowserRouter>
        </TooltipProvider>
      </NotificationProvider>
    </AuthProvider>
  </ThemeProvider>
  );
}

export default App;