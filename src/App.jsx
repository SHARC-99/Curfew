import React, { useCallback, useEffect, useState } from 'react';
import { api } from './lib/api.js';
import { disconnectSocket, getSocket } from './lib/socket.js';
import Header from './components/Header.jsx';
import BottomNav from './components/BottomNav.jsx';
import AuthScreen from './components/AuthScreen.jsx';
import SettingsSheet from './components/SettingsSheet.jsx';
import AdminSheet from './components/AdminSheet.jsx';
import Toast from './components/Toast.jsx';
import ChatTab from './tabs/ChatTab.jsx';
import CabTab from './tabs/CabTab.jsx';
import ConnectTab from './tabs/ConnectTab.jsx';
import FoodTab from './tabs/FoodTab.jsx';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [authConfig, setAuthConfig] = useState(null);
  const [user, setUser] = useState(null);
  const [alias, setAlias] = useState(null);
  const [curfew, setCurfew] = useState(null);

  const [activeTab, setActiveTab] = useState('chat');
  const [inActiveChatRoom, setInActiveChatRoom] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [createModalTab, setCreateModalTab] = useState(null);
  const [toast, setToast] = useState(null);
  const [badges, setBadges] = useState({ cab: 0, food: 0, connect: 0 });
  const [installPrompt, setInstallPrompt] = useState(null);

  // Theme preference: light | dark | system (default light warm cream)
  const [theme, setTheme] = useState(() => localStorage.getItem('curfew_theme') || 'light');

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Apply light/dark theme to <html>
  useEffect(() => {
    localStorage.setItem('curfew_theme', theme);
    const root = document.documentElement;
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const shouldDark = theme === 'dark' || (theme === 'system' && prefersDark);
    root.classList.toggle('dark', shouldDark);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', shouldDark ? '#12131A' : '#F5F4F0');
  }, [theme]);

  // Bootstrap config + session
  useEffect(() => {
    (async () => {
      try {
        const cfg = await api('/auth/config');
        setAuthConfig(cfg);
        setCurfew(cfg.curfew);

        try {
          const me = await api('/auth/me');
          setUser(me.user);
          setAlias(me.alias);
          setCurfew(me.curfew);
        } catch {
          setUser(null);
        }
      } catch (err) {
        showToast(err.message || 'Could not reach server', 'error');
      } finally {
        setBooting(false);
      }
    })();
  }, [showToast]);

  // Capture Chrome/Android PWA install prompt
  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  async function handleInstallPwa() {
    if (!installPrompt) return;
    installPrompt.prompt();
    const res = await installPrompt.userChoice.catch(() => null);
    if (res?.outcome === 'accepted') {
      showToast('Curfew added to your home screen!', 'success');
      setInstallPrompt(null);
    }
  }

  const refreshBadges = useCallback(async () => {
    try {
      const b = await api('/badges');
      setBadges((prev) => ({ ...prev, cab: b.cab || 0, food: b.food || 0 }));
    } catch {
      // ignore
    }
  }, []);

  // Keep global curfew status + live Cab/Food/Connect notifications synced via Socket.io
  useEffect(() => {
    if (!user) return;
    refreshBadges();

    const socket = getSocket();
    if (!socket.connected) socket.connect();

    const onStatus = (nextStatus) => setCurfew(nextStatus);
    const onCabNotify = (data) => {
      showToast(data.message || 'Cab update!', 'info');
      refreshBadges();
    };
    const onFoodNotify = (data) => {
      showToast(data.message || 'Snack stall update!', 'info');
      refreshBadges();
    };
    const onConnectNotify = (data) => {
      showToast(data.message || 'Event update from host!', 'info');
      setBadges((prev) => ({ ...prev, connect: activeTab === 'connect' ? 0 : (prev.connect || 0) + 1 }));
    };
    const onCabOrFoodChange = () => refreshBadges();
    const onAccountBanned = (data) => {
      showToast(data?.message || 'Account suspended.', 'error');
      disconnectSocket();
      setUser(null);
      setAlias(null);
    };

    socket.on('curfew:status', onStatus);
    socket.on('cab:notify', onCabNotify);
    socket.on('food:notify', onFoodNotify);
    socket.on('connect:notify', onConnectNotify);
    socket.on('cab:updated', onCabOrFoodChange);
    socket.on('food:updated', onCabOrFoodChange);
    socket.on('account:banned', onAccountBanned);

    return () => {
      socket.off('curfew:status', onStatus);
      socket.off('cab:notify', onCabNotify);
      socket.off('food:notify', onFoodNotify);
      socket.off('connect:notify', onConnectNotify);
      socket.off('cab:updated', onCabOrFoodChange);
      socket.off('food:updated', onCabOrFoodChange);
      socket.off('account:banned', onAccountBanned);
    };
  }, [user, activeTab, refreshBadges, showToast]);

  function handleAuthenticated(res) {
    setUser(res.user);
    setAlias(res.alias);
    setCurfew(res.curfew);
  }

  function handleLoggedOut() {
    disconnectSocket();
    setSettingsOpen(false);
    setUser(null);
    setAlias(null);
  }

  if (booting) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[var(--bg)]">
        <div className="text-center space-y-2 animate-pulse">
          <div className="font-serif-display text-3xl font-bold text-[var(--ink)]">curfew</div>
          <p className="text-xs text-[var(--muted)]">Waking up campus...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <Toast toast={toast} />
        <AuthScreen
          authConfig={authConfig}
          onAuthenticated={handleAuthenticated}
          showToast={showToast}
        />
      </>
    );
  }

  // Hide the "+ New Room" FAB when Chat tab is asleep (daytime 4 AM – 7 PM) or inside an open chat room
  const showFab = !inActiveChatRoom && !(activeTab === 'chat' && !curfew?.isOpen);

  return (
    <div className="min-h-dvh bg-[var(--bg)] flex justify-center">
      <Toast toast={toast} />

      <div className="w-full max-w-[460px] min-h-dvh flex flex-col relative">
        <Header
          alias={alias}
          curfew={curfew}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <main className="flex-1">
          {activeTab === 'chat' && (
            <ChatTab
              user={user}
              alias={alias}
              curfew={curfew}
              onCurfewUpdated={setCurfew}
              onNavigateTab={setActiveTab}
              createOpen={createModalTab === 'chat'}
              onCloseCreate={() => setCreateModalTab(null)}
              onActiveRoomChange={setInActiveChatRoom}
              showToast={showToast}
            />
          )}

          {activeTab === 'cab' && (
            <CabTab
              createOpen={createModalTab === 'cab'}
              onCloseCreate={() => setCreateModalTab(null)}
              showToast={showToast}
            />
          )}

          {activeTab === 'connect' && (
            <ConnectTab
              createOpen={createModalTab === 'connect'}
              onCloseCreate={() => setCreateModalTab(null)}
              showToast={showToast}
            />
          )}

          {activeTab === 'food' && (
            <FoodTab
              createOpen={createModalTab === 'food'}
              onCloseCreate={() => setCreateModalTab(null)}
              showToast={showToast}
            />
          )}
        </main>

        {!inActiveChatRoom && (
          <BottomNav
            activeTab={activeTab}
            onChangeTab={(next) => {
              setActiveTab(next);
              if (next === 'connect') setBadges((prev) => ({ ...prev, connect: 0 }));
            }}
            onPrimaryAction={() => setCreateModalTab(activeTab)}
            showFab={showFab}
            badges={badges}
          />
        )}

        <SettingsSheet
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          user={user}
          alias={alias}
          onAliasUpdated={setAlias}
          theme={theme}
          onChangeTheme={setTheme}
          curfew={curfew}
          isDev={Boolean(authConfig?.isDev)}
          onCurfewUpdated={setCurfew}
          onOpenAdmin={() => setAdminOpen(true)}
          canInstallPwa={Boolean(installPrompt)}
          onInstallPwa={handleInstallPwa}
          onLoggedOut={handleLoggedOut}
          showToast={showToast}
        />

        <AdminSheet
          open={adminOpen}
          onClose={() => setAdminOpen(false)}
          showToast={showToast}
        />
      </div>
    </div>
  );
}
