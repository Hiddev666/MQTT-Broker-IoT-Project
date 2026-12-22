import { useEffect, useState } from 'react';
import { api, setOnUnauthorized, type AuthUser } from './lib/api.ts';
import { matchPath, useNavigate, usePathname } from './lib/router.ts';
import { Layout } from './components/Layout.tsx';
import { LoginPage } from './pages/Login.tsx';
import { OverviewPage } from './pages/Overview.tsx';
import { CreateOtpPage } from './pages/CreateOtp.tsx';
import { ActiveDeliveryPage } from './pages/ActiveDelivery.tsx';
import { DeliveryHistoryPage } from './pages/DeliveryHistory.tsx';
import { DeliveryDetailPage } from './pages/DeliveryDetail.tsx';
import { DeviceDetailPage } from './pages/DeviceDetail.tsx';
import { ComponentTestingPage } from './pages/ComponentTestingPage.tsx';
import { WhatsAppStatusPage } from './pages/WhatsAppStatus.tsx';
import { SettingsPage } from './pages/Settings.tsx';

export function App() {
  const pathname = usePathname();
  const navigate = useNavigate();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [booting, setBooting] = useState(true);

  useEffect(() => {
    setOnUnauthorized(() => {
      setUser(null);
      if (window.location.pathname !== '/login') {
        navigate('/login', true);
      }
    });
    return () => setOnUnauthorized(null);
  }, [navigate]);

  useEffect(() => {
    let active = true;
    api
      .me()
      .then((me) => {
        if (!active) return;
        setUser(me);
        if (window.location.pathname === '/login') {
          navigate('/', true);
        }
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
        if (window.location.pathname !== '/login') {
          navigate('/login', true);
        }
      })
      .finally(() => {
        if (active) setBooting(false);
      });
    return () => {
      active = false;
    };
  }, [navigate]);

  if (booting) {
    return (
      <div className="state-box" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <span className="spinner" aria-hidden="true" />
        <div style={{ marginTop: 10 }}>Memeriksa sesi owner…</div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        onSuccess={(loggedIn) => {
          setUser(loggedIn);
          navigate('/', true);
        }}
      />
    );
  }

  async function handleLogout() {
    await api.logout();
    setUser(null);
    navigate('/login', true);
  }

  let page = <OverviewPage />;
  if (pathname === '/' || pathname === '/overview') {
    page = <OverviewPage />;
  } else if (pathname === '/deliveries/create') {
    page = <CreateOtpPage />;
  } else if (pathname === '/deliveries/active') {
    page = <ActiveDeliveryPage />;
  } else if (pathname === '/deliveries') {
    page = <DeliveryHistoryPage />;
  } else if (pathname === '/devices') {
    page = <DeviceDetailPage />;
  } else if (pathname === '/component-testing') {
    page = <ComponentTestingPage />;
  } else if (pathname === '/whatsapp') {
    page = <WhatsAppStatusPage />;
  } else if (pathname === '/settings') {
    page = <SettingsPage />;
  } else {
    const deliveryMatch = matchPath('/deliveries/:id', pathname);
    const deviceMatch = matchPath('/devices/:id', pathname);
    if (deliveryMatch?.id) {
      page = <DeliveryDetailPage deliveryId={deliveryMatch.id} />;
    } else if (deviceMatch?.id) {
      page = <DeviceDetailPage deviceCodeParam={deviceMatch.id} />;
    } else {
      page = <OverviewPage />;
    }
  }

  return (
    <Layout user={user} onLogout={handleLogout}>
      {page}
    </Layout>
  );
}
