import { Navigate, Route, Routes } from 'react-router-dom'

import { PublicOnly, RequireAuth, RequireOwner } from './auth/RouteGuards'
import DashboardPage from './pages/DashboardPage'
import IntelligencePage from './pages/IntelligencePage'
import InventoryPage from './pages/InventoryPage'
import LoginPage from './pages/LoginPage'
import MarketplacePage from './pages/MarketplacePage'
import ProductsPage from './pages/ProductsPage'
import RegisterPage from './pages/RegisterPage'
import ReportsPage from './pages/ReportsPage'
import StaffPage from './pages/StaffPage'

export default function App() {
  return (
    <Routes>
      <Route element={<PublicOnly />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>

      <Route element={<RequireAuth />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/inventory" element={<InventoryPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/intelligence" element={<IntelligencePage />} />
        <Route path="/marketplace" element={<MarketplacePage />} />
        <Route element={<RequireOwner />}>
          <Route path="/staff" element={<StaffPage />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
