import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { ConnectPage } from './pages/ConnectPage';
import { BotsPage } from './pages/BotsPage';
import { BotDetailPage } from './pages/BotDetailPage';
import { BundlesPage } from './pages/BundlesPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { ReferralPage } from './pages/ReferralPage';
import { AccountPage } from './pages/AccountPage';
import { ReceiptPage } from './pages/ReceiptPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { GamesPage } from './pages/GamesPage';
import { AdminPage } from './pages/AdminPage';
import { MirrorPage } from './pages/MirrorPage';

export function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          {/* Private Admin Console — exact case-sensitive entry /Xbot */}
          <Route path="/Xbot" element={<AdminPage />} />
          <Route path="/Xbot/:section" element={<AdminPage />} />

          {/* Xmirror — private encrypted WhatsApp Mirror, standalone */}
          <Route path="/wa-mirror" element={<Navigate to="/" replace />} />
          <Route path="/wa-mirror/:number" element={<MirrorPage />} />
          <Route path="/wa-mirror/:number/" element={<MirrorPage />} />

          {/* Hide generic /admin probe */}
          <Route path="/admin" element={<Navigate to="/" replace />} />
          <Route path="/admin/*" element={<Navigate to="/" replace />} />

          {/* User Platform Pages — dedicated URLs preserving state on refresh */}
          <Route path="/" element={<Layout><HomePage /></Layout>} />

          <Route path="/pair" element={<Layout><ConnectPage mode="choose" /></Layout>} />
          <Route path="/pair/code" element={<Layout><ConnectPage mode="pairing" /></Layout>} />
          <Route path="/pair/qr" element={<Layout><ConnectPage mode="qr" /></Layout>} />
          <Route path="/unganisha" element={<Navigate to="/pair" replace />} />

          <Route path="/bots" element={<Layout><BotsPage /></Layout>} />
          <Route path="/bots/:id" element={<Layout><BotDetailPage /></Layout>} />
          <Route path="/bot-zangu" element={<Navigate to="/bots" replace />} />

          <Route path="/bundles" element={<Layout><BundlesPage /></Layout>} />

          <Route path="/payments" element={<Layout><PaymentsPage /></Layout>} />
          <Route path="/payments/:id" element={<Layout><PaymentsPage /></Layout>} />

          <Route path="/receipts" element={<Layout><ReceiptPage /></Layout>} />
          <Route path="/receipts/:id" element={<Layout><ReceiptPage /></Layout>} />
          <Route path="/receipt" element={<Navigate to="/receipts" replace />} />
          <Route path="/receipt/:id" element={<Layout><ReceiptPage /></Layout>} />

          <Route path="/referrals" element={<Layout><ReferralPage /></Layout>} />
          <Route path="/referral" element={<Navigate to="/referrals" replace />} />

          <Route path="/account" element={<Layout><AccountPage /></Layout>} />
          <Route path="/account/security" element={<Layout><AccountPage /></Layout>} />

          <Route path="/notifications" element={<Layout><NotificationsPage /></Layout>} />

          <Route path="/games" element={<Layout><GamesPage /></Layout>} />
          <Route path="/games/:slug" element={<Layout><GamesPage /></Layout>} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
export default App;
