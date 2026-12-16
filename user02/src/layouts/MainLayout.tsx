import { Suspense, lazy } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Topbar from "../components/Topbar";
import Sidebar from "../components/Sidebar";
import Footer from "../components/Footer.tsx";
import MobileTabBar from "../components/MobileTabBar";
import RouteFallback from "../components/RouteFallback";
import { LOBBY_RAIL_SLOT_ID } from "../components/casino/lobbyModel";
import { NovaUtilityRail } from "../components/nova/NovaWorkspace";
import { useFeatureFlags } from "../hooks/useAppSettings";
import { useTranslation } from "react-i18next";

/** Account and info pages share the matchbook account styling (styles/nova-account.css). */
const ACCOUNT_PATHS = ["/deposit", "/withdrawal", "/statements", "/my-bets", "/bonus", "/referral", "/vip", "/settings", "/terms", "/privacy"];
const PlayerSupportChat = lazy(() => import('../components/PlayerSupportChat'));

export default function MainLayout() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const isAccountPage = ACCOUNT_PATHS.some(path => pathname === path || pathname.startsWith(`${path}/`));
  // The Live Casino and Slots lobbies bring their own category rail (Featured Lounge, owner 2026-12-05).
  const isLobbyPage = pathname === "/casino" || pathname === "/slots";
  // Sports switched off: the sports rail would list nothing, so it is left out and the page runs full width with the
  // content centred between equal margins (owner 2026-12-05, asiaclub). Language stays on the Settings page.
  const { sportsEnabled } = useFeatureFlags();
  const shellMode = isLobbyPage ? " nova-shell-lobby" : sportsEnabled ? "" : " nova-shell-nosports";
  return (
    <div className={`nova-shell nova-shell-minimal nova-shell-matchbook${shellMode} min-h-screen text-[color:var(--text)]`} data-ui-radius="square">
      <a href="#main-content" className="nova-skip-link">{t('nova.skipToContent')}</a>
      <Topbar />
      {/* Trader Desk (owner 2026-12-05, mockup D1): the sports rail on the left, the bet slip docked on the right of the
          event page (BetSlipDock). */}
      {/* On the lobbies the left column is a slim category rail instead; CasinoSearch renders into this slot. */}
      {isLobbyPage ? <div id={LOBBY_RAIL_SLOT_ID} className="nova-lobby-sidebar" /> : sportsEnabled ? <Sidebar /> : null}

      <div className="nova-workspace flex-1 flex flex-col min-w-0" data-ui-radius="square">
        <main
          id="main-content"
          data-ui-radius="square"
          tabIndex={-1}
          className={`nova-content${isAccountPage ? " nova-acct" : ""} flex-1 min-w-0 space-y-6 mx-auto w-full`}
        >
          {/* Route components are lazy chunks; hold the layout steady while one loads. */}
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </main>

        <Footer />
        <MobileTabBar />
      </div>
      <NovaUtilityRail />
      <Suspense fallback={null}><PlayerSupportChat /></Suspense>
    </div>
  );
}
