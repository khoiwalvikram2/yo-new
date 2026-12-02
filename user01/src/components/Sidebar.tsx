import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import type { LanguageCode } from "@/types";
import { getLanguageFromStorage } from "@/lib/locale";
import { ChevronDown, Trophy } from "lucide-react";
import { useFeatureFlags, useParsedSettings, useSportsIconStyle } from "../hooks/useAppSettings";
import { sportIcon as styledIcon, sportIconClass } from "./nova/exchange-home/exchangeShared";
import { useTranslation } from "react-i18next";
import SidebarFooter from "./sidebar/SidebarFooter";
import { languages } from "./sidebar/localeData";
import { ALL_SPORTS_SIDEBAR } from "./sports/allSportsList";
import { eventUrl, isStale, rankSport, startOf } from "./nova/exchange-home/exchangeShared";
import { useSportsEventsData } from "./sports/useSportsEventsData";
import type { EventItem, SportType } from "@/types";
import "./sidebar/matchbook-sidebar.css";

const POPULAR_LEAGUE_LIMIT = 8;
/** An open sport lists this many competitions, and an open competition this many matches; the rest are a link away. */
const TREE_LEAGUE_LIMIT = 6;
const TREE_MATCH_LIMIT = 5;

type TreeLeague = { league: string; events: EventItem[]; live: boolean };

/** The busiest open competitions (stale fixtures left out): priority sports first, then by fixture count. */
function popularLeaguesOf(events: EventItem[]) {
  const counts = new Map<string, { sport: SportType; league: string; count: number }>();
  for (const event of events) {
    if (!event.league || isStale(event)) continue;
    const key = `${event.sport}|${event.league}`;
    const entry = counts.get(key) ?? { sport: event.sport, league: event.league, count: 0 };
    entry.count += 1;
    counts.set(key, entry);
  }
  return [...counts.values()]
    .sort((a, b) => rankSport(a.sport) - rankSport(b.sport) || b.count - a.count)
    .slice(0, POPULAR_LEAGUE_LIMIT);
}

/** Each sport's open competitions for the All Sports tree: competitions with a live match first, then the soonest;
    inside one, live matches first, then by start time. */
function sportTreeOf(events: EventItem[]) {
  const bySport = new Map<string, Map<string, EventItem[]>>();
  for (const event of events) {
    if (!event.league || isStale(event)) continue;
    const leagues = bySport.get(event.sport) ?? new Map<string, EventItem[]>();
    leagues.set(event.league, [...(leagues.get(event.league) ?? []), event]);
    bySport.set(event.sport, leagues);
  }
  const byPlay = (a: EventItem, b: EventItem) => Number(Boolean(b.isLive)) - Number(Boolean(a.isLive)) || startOf(a) - startOf(b);
  const tree = new Map<string, TreeLeague[]>();
  for (const [sport, leagues] of bySport) {
    tree.set(sport, [...leagues].map(([league, list]) => {
      const sorted = [...list].sort(byPlay);
      return { league, events: sorted, live: sorted.some(event => event.isLive) };
    }).sort((a, b) => Number(b.live) - Number(a.live) || startOf(a.events[0]) - startOf(b.events[0])));
  }
  return tree;
}

/** Cricket, Football and Tennis lead the All Sports tree (owner 2026-12-02); the rest keep the shared list's order. */
const SIDEBAR_LEAD = ["cricket", "football", "tennis"];
const leadRank = (key: string) => { const index = SIDEBAR_LEAD.indexOf(key); return index < 0 ? SIDEBAR_LEAD.length : index; };
const SIDEBAR_SPORTS = ALL_SPORTS_SIDEBAR.map((sport, order) => ({ sport, order }))
  .sort((a, b) => leadRank(a.sport.key) - leadRank(b.sport.key) || a.order - b.order)
  .map(({ sport }) => sport);

/** "Apr 21, 19:30 IST" in the platform time zone. */
function matchStart(iso: string, timeZone: string) {
  const date = new Date(iso);
  try {
    const day = date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone });
    const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone });
    const zone = timeZone === "Asia/Kolkata" ? "IST"
      : new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" }).formatToParts(date).find(part => part.type === "timeZoneName")?.value;
    return `${day}, ${time}${zone ? ` ${zone}` : ""}`;
  } catch {
    return date.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  }
}

function SideLink({ to, active, icon, count, children }: { to: string; active: boolean; icon: ReactNode; count?: number; children: ReactNode }) {
  return <Link to={to} className={`nova-mb-side-link${active ? " active" : ""}`} aria-current={active ? "page" : undefined}>
    <span className="nova-mb-side-icon" aria-hidden="true">{icon}</span><span className="nova-mb-side-text">{children}</span>
    {count !== undefined && <span className="nova-mb-side-count">{count}</span>}
  </Link>;
}

/** Matchbook's footer clock: "13:13 | 15 Oct 2026" in the platform time zone. */
function SidebarClock({ timeZone }: { timeZone: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let interval: number | undefined;
    // Tick on the minute boundary so the display never lags by up to a minute.
    const timeout = window.setTimeout(() => {
      setNow(new Date());
      interval = window.setInterval(() => setNow(new Date()), 60_000);
    }, 60_000 - (Date.now() % 60_000));
    return () => { window.clearTimeout(timeout); window.clearInterval(interval); };
  }, []);
  let time: string;
  let date: string;
  try {
    time = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone });
    date = now.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone });
  } catch {
    time = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
    date = now.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  }
  return <div className="nova-mb-side-clock"><time dateTime={now.toISOString()}>{time}</time><span aria-hidden="true">|</span><span>{date}</span></div>;
}

export default function Sidebar() {
  const [selectedLanguage] = useState<LanguageCode>(getLanguageFromStorage());
  const features = useFeatureFlags();
  const settings = useParsedSettings();
  const { pathname, search } = useLocation();
  const { t } = useTranslation();
  const selectedSport = pathname === "/sports" ? new URLSearchParams(search).get("sport") : null;
  const selectedLeague = pathname === "/sports" ? new URLSearchParams(search).get("league") : null;
  const here = pathname + search;
  const timeZone = settings.timeZone || "Asia/Kolkata";

  // One sports-list load feeds both sections; the sidebar stays mounted across routes, so it loads once per visit.
  const { events, loading, error } = useSportsEventsData();
  const popularLeagues = useMemo(() => (features.sportsEnabled && !loading ? popularLeaguesOf(events) : []), [features.sportsEnabled, loading, events]);
  const tree = useMemo(() => sportTreeOf(events), [events]);

  // The open sport: the player's last choice, else the sport on screen, else the first one with open matches.
  const routeSport = SIDEBAR_SPORTS.some(sport => sport.key === selectedSport) ? selectedSport : null;
  const [chosenSport, setChosenSport] = useState<string | null | undefined>(undefined);
  useEffect(() => { if (routeSport) setChosenSport(routeSport); }, [routeSport]);
  const openSport = chosenSport !== undefined ? chosenSport : routeSport ?? SIDEBAR_SPORTS.find(sport => tree.has(sport.key))?.key ?? null;
  const [leagueOpen, setLeagueOpen] = useState<Record<string, boolean>>({});
  const treeId = useId();

  const scroller = useRef<HTMLDivElement>(null);
  const [moreBelow, setMoreBelow] = useState(false);
  const syncMore = useCallback(() => {
    const el = scroller.current;
    if (el) setMoreBelow(el.scrollTop + el.clientHeight < el.scrollHeight - 4);
  }, []);
  useEffect(() => {
    syncMore();
    window.addEventListener("resize", syncMore);
    return () => window.removeEventListener("resize", syncMore);
  }, [syncMore, features.sportsEnabled, features.casinoEnabled, features.matkaEnabled, events, openSport, leagueOpen]);
  const scrollMore = () => scroller.current?.scrollBy({
    top: scroller.current.clientHeight * 0.7,
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });

  const iconStyle = useSportsIconStyle();
  // The colourful set when the whitelabel chose one, else the list's own single-colour image.
  const sportIcon = (key: string, src?: string) => {
    const colorful = sportIconClass(key, iconStyle);
    const image = colorful ? styledIcon(key, iconStyle) : src;
    return image ? <img src={image} alt="" className={colorful} /> : null;
  };
  // The tree's tile: the colourful set keeps its colours; the single-colour glyph is masked so it takes the accent.
  const sportTile = (sport: (typeof SIDEBAR_SPORTS)[number]) => {
    const colorful = sportIconClass(sport.key, iconStyle);
    if (colorful) return <img src={styledIcon(sport.key, iconStyle)} alt="" className={colorful} />;
    if (sport.imageSrc) return <span className="nova-mb-sport-glyph" style={{ "--sport-glyph": `url("${sport.imageSrc}")` } as CSSProperties} />;
    const Icon = sport.icon ?? Trophy;
    return <Icon />;
  };
  const toggleSport = (key: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    // A second click on the sport already on screen folds it away; any other click opens it (and the link navigates).
    if (openSport === key && routeSport === key) {
      event.preventDefault();
      setChosenSport(null);
    } else {
      setChosenSport(key);
    }
  };

  return (
    <aside className="nova-sidebar nova-mb-sidebar hidden min-[801px]:flex flex-col shrink-0 overflow-hidden" aria-label={t("nova.sidebarNavigation")} data-ui-radius="square">
      <div className="nova-mb-side-scroll" ref={scroller} onScroll={syncMore}>
        {/* Design A: the products are in the header's nav row, so Popular lists the busiest open competitions (the
            home's Quick leagues rule: priority sports first, busiest within each). Without sports there is none. */}
        {features.sportsEnabled && popularLeagues.length > 0 && (
          <nav className="nova-mb-side-section" aria-labelledby="nova-mb-popular">
            <h2 id="nova-mb-popular" className="nova-mb-side-heading">{t("sidebar.popular", { defaultValue: "Popular" })}</h2>
            {popularLeagues.map(entry => (
              <SideLink key={`${entry.sport}|${entry.league}`} to={`/sports?sport=${entry.sport}&league=${encodeURIComponent(entry.league)}`}
                active={selectedSport === entry.sport && selectedLeague === entry.league} icon={sportIcon(entry.sport, ALL_SPORTS_SIDEBAR.find(sport => sport.key === entry.sport)?.imageSrc)}
                count={entry.count}>
                {entry.league}
              </SideLink>
            ))}
          </nav>
        )}

        {/* All Sports is a tree (owner 2026-12-02): Cricket, Football and Tennis first; a sport opens to its open
            competitions, and a competition to its matches with the start time and a Live badge. */}
        {features.sportsEnabled && (
          <nav className="nova-mb-side-section nova-mb-sport-tree" aria-labelledby="nova-mb-all-sports">
            <h2 id="nova-mb-all-sports" className="nova-mb-side-heading">{t("sidebar.allSports", { defaultValue: "All Sports" })}</h2>
            <ul className="nova-mb-sport-list" role="list">
              {SIDEBAR_SPORTS.map(sport => {
                const leagues = tree.get(sport.key) ?? [];
                const open = openSport === sport.key;
                const active = selectedSport === sport.key && !selectedLeague;
                const live = leagues.some(entry => entry.live);
                const panelId = `${treeId}-${sport.key}`;
                return (
                  <li key={sport.key} className={`nova-mb-sport${open ? " is-open" : ""}`}>
                    <Link to={`/sports?sport=${sport.key}`} className={`nova-mb-sport-row${active ? " active" : ""}`}
                      aria-current={active ? "page" : undefined} aria-expanded={open} aria-controls={open ? panelId : undefined}
                      onClick={toggleSport(sport.key)}>
                      <span className="nova-mb-sport-tile" aria-hidden="true">{sportTile(sport)}</span>
                      <span className="nova-mb-side-text">{sport.label}</span>
                      {live && <span className="nova-mb-sport-live" title={t("nova.inPlay")}><span className="sr-only">{t("nova.inPlay")}</span></span>}
                    </Link>
                    {open && (
                      <div id={panelId} className="nova-mb-sport-children">
                        {leagues.length === 0 ? (
                          <p className="nova-mb-sport-state" role="status">
                            {loading ? t("nova.loadingEvents") : error ? t("nova.eventLoadError") : t("nova.noUpcoming")}
                          </p>
                        ) : <>
                          {leagues.slice(0, TREE_LEAGUE_LIMIT).map((entry, index) => {
                            const key = `${sport.key}|${entry.league}`;
                            const leagueIsOpen = leagueOpen[key] ?? (index === 0 || (selectedSport === sport.key && selectedLeague === entry.league));
                            const listId = `${panelId}-${index}`;
                            return (
                              <div key={entry.league} className="nova-mb-league">
                                <button type="button" className="nova-mb-league-head" aria-expanded={leagueIsOpen} aria-controls={leagueIsOpen ? listId : undefined}
                                  onClick={() => setLeagueOpen(state => ({ ...state, [key]: !leagueIsOpen }))}>
                                  <span>{entry.league}</span>
                                  <ChevronDown aria-hidden="true" />
                                </button>
                                {leagueIsOpen && (
                                  <ul id={listId} className="nova-mb-league-matches" role="list">
                                    {entry.events.slice(0, TREE_MATCH_LIMIT).map(event => {
                                      const to = eventUrl(event);
                                      const current = here === to;
                                      return (
                                        <li key={event.eventId || `${event.eventName}-${event.startISO}`}>
                                          <Link to={to} className={`nova-mb-match${current ? " active" : ""}`} aria-current={current ? "page" : undefined}>
                                            <span className="nova-mb-match-name">{event.eventName}</span>
                                            <time dateTime={event.startISO}>{matchStart(event.startISO, timeZone)}</time>
                                            {event.isLive && <span className="nova-mb-match-live">{t("nova.live")}</span>}
                                          </Link>
                                        </li>
                                      );
                                    })}
                                    {entry.events.length > TREE_MATCH_LIMIT && (
                                      <li>
                                        <Link className="nova-mb-match-more" to={`/sports?sport=${sport.key}&league=${encodeURIComponent(entry.league)}`}>
                                          <span>{t("nova.viewLeague")}</span><span className="nova-mb-match-more-count">{entry.events.length}</span>
                                        </Link>
                                      </li>
                                    )}
                                  </ul>
                                )}
                              </div>
                            );
                          })}
                          {leagues.length > TREE_LEAGUE_LIMIT && (
                            <Link className="nova-mb-match-more" to={`/sports?sport=${sport.key}`}>{t("nova.allSportMarkets", { sport: sport.label })}</Link>
                          )}
                        </>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </nav>
        )}

        {/* The Matka, Casino and Help sections were removed by the owner (2026-10-29). Their pages stay reachable:
            Matka entries from the Matka page, Bonus from the header, account menu and footer, Play controls from the
            account menu, footer and right rail, Help & support from the right rail. */}
      </div>

      <div className="nova-mb-side-bottom">
        {moreBelow && (
          <button type="button" className="nova-mb-side-more" onClick={scrollMore} aria-label={t("sidebar.showMore", { defaultValue: "Show more" })}>
            <ChevronDown aria-hidden="true" />
          </button>
        )}
        <SidebarFooter
          languages={languages}
          initialLanguage={selectedLanguage}
          baseCurrency={settings.baseCurrency}
          timeZone={settings.timeZone}
        />
        <SidebarClock timeZone={settings.timeZone || "Asia/Kolkata"} />
      </div>
    </aside>
  );
}
