import CasinoLobby from "@/components/casino/CasinoLobby";
import { usePageSEO } from "../hooks/usePageSEO";
import "@/components/nova/exchange-home/nova-exchange-home.css";
import "@/components/casino/casino-lobby.css";

/** The Slots lobby, "D · Tabs + Grid" (owner 2026-12-28): the admin's slot categories in one grid. */
export default function SlotsPage() {
  usePageSEO({
    title: "Slots",
    description: "Explore the slot games available on this platform",
  });

  return <CasinoLobby kind="slots" />;
}
