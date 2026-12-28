import CasinoLobby from "../components/casino/CasinoLobby";
import { usePageSEO } from "../hooks/usePageSEO";
import "../components/nova/exchange-home/nova-exchange-home.css";
import "../components/casino/casino-lobby.css";

/** The Casino lobby, "D · Tabs + Grid" (owner 2026-12-28): Live Casino and the admin's Casino tab in one grid. */
export default function CasinoPage() {
  usePageSEO({
    title: "Casino",
    description: "Explore the casino games available on this platform",
  });

  return <CasinoLobby kind="live" />;
}
