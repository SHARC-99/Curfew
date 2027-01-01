import React, { useCallback, useEffect, useState } from 'react';
import { api } from './lib/api.js';
import { disconnectSocket, getSocket } from './lib/socket.js';
import Header from './components/Header.jsx';
import BottomNav from './components/BottomNav.jsx';
import AuthScreen from './components/AuthScreen.jsx';
import SettingsSheet from './components/SettingsSheet.jsx';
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
  const [createModalTab, setCreateModalTab] = useState(null);
  const [toast, setToast] = useState(null);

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

  // Keep global curfew status synced via Socket.io when logged in
  useEffect(() => {
    if (!user) return;
    const socket = getSocket();
    if (!socket.connected) socket.connect();

    const onStatus = (nextStatus) => setCurfew(nextStatus);
    socket.on('curfew:status', onStatus);
    return () => {
      socket.off('curfew:status', onStatus);
    };
  }, [user]);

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
            onChangeTab={setActiveTab}
            onPrimaryAction={() => setCreateModalTab(activeTab)}
            showFab={showFab}
          />
        )}

        <SettingsSheet
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          alias={alias}
          onAliasUpdated={setAlias}
          theme={theme}
          onChangeTheme={setTheme}
          curfew={curfew}
          isDev={Boolean(authConfig?.isDev)}
          onCurfewUpdated={setCurfew}
          onLoggedOut={handleLoggedOut}
          showToast={showToast}
        />
      </div>
    </div>
  );
}
