import React, { useMemo, useState, useEffect, useCallback, useId, useRef } from 'react';
import clsx from 'clsx';
import { Avatar } from '@/ui/components/Avatar';
import { DataTable, type DataTableColumn } from '@/ui/components/DataTable';
import { DescriptionList } from '@/ui/components/DescriptionList';
import { IconButton } from '@/ui/components/IconButton';
import { SearchField } from '@/ui/components/SearchField';
import { SegmentedControl } from '@/ui/components/SegmentedControl';
import { StatusPill } from '@/ui/components/StatusPill';
import { Tooltip } from '@/ui/components/Tooltip';
import styles from './MarketBook.module.css';
import { IconChevronUp, IconChevronDown } from '@tabler/icons-react';
import { useCurrency } from '@/shared/core/CurrencyContext';
import { useAuthStore } from '@/shared/core/authStore';
import { calculateFancyBook, calculateFancyBookByPlayer, type FancyBookEntry, type FancyBookPlayerBreakdown } from '../utils/fancyBookCalculator';
import { PlayerFlagIndicator } from './PlayerFlagIndicator';
import type { BookViewContext } from '../utils/bookCalculator';

// Helper to normalize flags from JSONB to string array
const normalizeFlags = (flags: unknown): string[] => {
  if (!flags) return [];
  if (Array.isArray(flags)) return flags;
  if (typeof flags === 'object') {
    const allFlags: string[] = [];
    const record = flags as { manual?: unknown; pattern?: unknown };
    if (record.manual && Array.isArray(record.manual)) {
      allFlags.push(...record.manual);
    }
    if (record.pattern && Array.isArray(record.pattern)) {
      allFlags.push(...record.pattern);
    }
    return allFlags;
  }
  return [];
};

const RANGE_OPTIONS = [{ value: 'summary', label: 'Summary' }, { value: 'full', label: 'Full Range' }] as const;
/** Full Range can run to 200 positions; the bar strip shows this many around the break-even. */
const STRIP_LIMIT = 25;
/** The plot's height in px, from its top value to its bottom value: profit and loss bars share this one scale. */
const PLOT = 112;
/** The row above the plot that names the break-even line, in px (the axis ticks are offset by it). */
const FLAG = 18;
/** Axis ticks closer than this to the zero tick, in px, would overlap it (11px labels). */
const TICK_GAP = 16;
/** A bar is width px wide, 4px round at its data end and square on the zero line. It is drawn in SVG because the shared
 *  radius policy (ui-shared/styles/radius.css) rounds every HTML element 5px on all four corners, SVG excepted. */
const BAR_WIDTH = 20;
function BarMark({ height, up }: { height: number; up: boolean }) {
  const w = BAR_WIDTH;
  const r = Math.min(4, height, w / 2);
  const d = up
    ? `M0 ${height} V${r} A${r} ${r} 0 0 1 ${r} 0 H${w - r} A${r} ${r} 0 0 1 ${w} ${r} V${height} Z`
    : `M0 0 H${w} V${height - r} A${r} ${r} 0 0 1 ${w - r} ${height} H${r} A${r} ${r} 0 0 1 0 ${height - r} Z`;
  return <svg className={styles.fill} width={w} height={height} style={{ height }} viewBox={`0 0 ${w} ${height}`} data-ui-radius="square" aria-hidden="true" focusable="false"><path d={d} /></svg>;
}
/** The legend's key mirrors the mark: a small rounded rect. */
function LegendKey({ className }: { className: string }) {
  return <svg className={className} width="10" height="10" viewBox="0 0 10 10" data-ui-radius="square" aria-hidden="true" focusable="false"><rect width="10" height="10" rx="2" /></svg>;
}
const compactNumber = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1, signDisplay: 'exceptZero' });
/** Where the book turns between two shown positions; the table tags the later one Break Even. */
const turnsAt = (previous: FancyBookEntry | null | undefined, entry: FancyBookEntry) =>
  previous != null && (previous.pnl < 0) !== (entry.pnl < 0);

interface FancyBookTableProps {
  market: { id?: string | number | null };
  bets: unknown[];
  isExpanded: boolean;
  onToggle: () => void;
  selectionId?: string;
  selectionName?: string;
  viewContext?: BookViewContext | null;
}

export const FancyBookTable: React.FC<FancyBookTableProps> = ({
  market,
  bets,
  isExpanded,
  onToggle,
  selectionId,
  selectionName,
  viewContext,
}) => {
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency();
  const isAgent = useAuthStore((s) => s.isAgent());
  const agent = useAuthStore((s) => s.agent);
  const [searchText, setSearchText] = useState('');
  const [showFullRange, setShowFullRange] = useState(false);
  const titleId = useId();

  // Reset search and view when market changes
  useEffect(() => {
    setSearchText('');
    setShowFullRange(false);
  }, [market?.id]);

  // Calculate fancy book
  const bookData = useMemo(() => {
    if (!bets || bets.length === 0 || !market?.id) {
      return null;
    }

    try {
      return calculateFancyBook(bets, String(market.id), selectionId, selectionName);
    } catch {
      return null;
    }
  }, [bets, market?.id, selectionId, selectionName]);

  // Calculate player breakdown
  const rawPlayerBreakdown = useMemo(() => {
    if (!bets || bets.length === 0 || !bookData || !market?.id) {
      return new Map<string, FancyBookPlayerBreakdown>();
    }

    try {
      return calculateFancyBookByPlayer(bets, String(market.id), selectionId, selectionName);
    } catch {
      return new Map<string, FancyBookPlayerBreakdown>();
    }
  }, [bets, market?.id, selectionId, selectionName, bookData]);

  // Helper: map an agent ID to its direct child ancestor when viewContext is provided
  const getDirectChildAgentId = useCallback((agentId: string): string | null => {
    if (!viewContext?.directChildAgentIds?.length) return agentId;
    if (viewContext.directChildAgentIds.includes(agentId)) return agentId;
    for (const directChildId of viewContext.directChildAgentIds) {
      const descendants = viewContext.getDescendantsOf(directChildId);
      if (descendants.includes(agentId)) {
        return directChildId;
      }
    }
    return null; // Not in any direct child's hierarchy
  }, [viewContext]);

  // Filter players based on view context:
  // - Agent view: show only direct players (no agent) or players under logged-in agent
  // - Whitelabel view with viewContext: show only players under root agents (direct children)
  const playerBreakdown = useMemo(() => {
    // Agent view: filter to logged-in agent's players only
    if (isAgent && agent?.id) {
      const filtered = new Map<string, import('../utils/fancyBookCalculator').FancyBookPlayerBreakdown>();
      rawPlayerBreakdown.forEach((breakdown, userId) => {
        if (breakdown.agentId == null || String(breakdown.agentId) === String(agent.id)) {
          filtered.set(userId, breakdown);
        }
      });
      return filtered;
    }
    
    // Whitelabel view with viewContext: filter to players under direct child agents
    if (viewContext?.directChildAgentIds?.length) {
      const filtered = new Map<string, import('../utils/fancyBookCalculator').FancyBookPlayerBreakdown>();
      rawPlayerBreakdown.forEach((breakdown, userId) => {
        // Include players with no agent (direct whitelabel players)
        if (!breakdown.agentId) {
          filtered.set(userId, breakdown);
          return;
        }
        // Include players whose agent is in a direct child's hierarchy
        const effectiveAgentId = getDirectChildAgentId(breakdown.agentId);
        if (effectiveAgentId) {
          // Update the breakdown with rolled-up agent info
          const viewAgentInfo = viewContext.getAgentInfo?.(effectiveAgentId);
          filtered.set(userId, {
            ...breakdown,
            agentId: effectiveAgentId,
            agentName: viewAgentInfo?.username || breakdown.agentName,
            agentScheme: (viewAgentInfo?.schemeType as 'COMMISSION' | 'SHARING' | 'CREDIT') || breakdown.agentScheme,
            agentRate: viewAgentInfo?.rate ?? breakdown.agentRate,
          });
        }
      });
      return filtered;
    }
    
    return rawPlayerBreakdown;
  }, [rawPlayerBreakdown, isAgent, agent?.id, viewContext, getDirectChildAgentId]);

  // Filter and sort entries
  const filteredEntries = useMemo(() => {
    if (!bookData || bookData.entries.length === 0) {
      return [];
    }

    let entries = [...bookData.entries];

    // If summary mode, show only top 5 profitable and worst 5 loss positions
    if (!showFullRange) {
      const profitable = entries.filter((e: { pnl: number }) => e.pnl > 0).sort((a, b) => b.pnl - a.pnl).slice(0, 5);
      const losses = entries.filter((e: { pnl: number }) => e.pnl < 0).sort((a, b) => a.pnl - b.pnl).slice(0, 5);
      const breakEven = entries.filter((e: { pnl: number }) => e.pnl === 0).slice(0, 1); // Show one break-even if exists
      entries = [...profitable, ...breakEven, ...losses].sort((a, b) => a.position - b.position);
    }

    // Filter by search (if searching for position number)
    if (searchText.trim()) {
      const search = searchText.trim();
      const positionNum = parseInt(search, 10);
      if (!isNaN(positionNum)) {
        entries = entries.filter((e) => e.position === positionNum);
      } else {
        // Search by player name - filter entries that have players matching the search
        const matchingUserIds = Array.from(playerBreakdown.keys()).filter((userId) => {
          const player = playerBreakdown.get(userId);
          return player?.userName.toLowerCase().includes(search.toLowerCase());
        });
        // Filter entries to only show positions where matching players have bets
        if (matchingUserIds.length > 0) {
          entries = entries.filter((entry) => {
            return Array.from(playerBreakdown.values()).some((player) => {
              if (!matchingUserIds.includes(player.userId)) return false;
              const playerEntry = player.entries.find((e: { position: number }) => e.position === entry.position);
              return playerEntry && playerEntry.pnl !== 0;
            });
          });
        } else {
          // No matching players, return empty
          entries = [];
        }
      }
    }

    return entries;
  }, [bookData, showFullRange, searchText, playerBreakdown]);

  // The bar strip shows the table's entries; a long Full Range keeps the window around the first turn
  const stripEntries = useMemo(() => {
    if (filteredEntries.length <= STRIP_LIMIT) return filteredEntries;
    const turn = filteredEntries.findIndex((entry, index) => turnsAt(filteredEntries[index - 1], entry));
    const start = turn < 0 ? 0 : Math.min(Math.max(0, turn - Math.floor(STRIP_LIMIT / 2)), filteredEntries.length - STRIP_LIMIT);
    return filteredEntries.slice(start, start + STRIP_LIMIT);
  }, [filteredEntries]);

  // A strip wider than its panel opens with the break-even column centred, not at its first position
  const stripRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const strip = stripRef.current;
    const turn = strip?.querySelector<HTMLElement>(`.${styles.breakEven}`);
    if (!strip || !turn) return;
    strip.scrollLeft = turn.offsetLeft - (strip.clientWidth - turn.offsetWidth) / 2;
  }, [stripEntries, isExpanded]);

  // Format P/L value as string (for Tag components)
  const formatPLString = (value: number) => {
    if (!Number.isFinite(value)) {
      return 'N/A';
    }
    const converted = convertFromWhitelabelCurrency(value);
    return formatAmount(converted);
  };


  const formatPL = (value: number) => Number.isFinite(value)
    ? <span className={value >= 0 ? styles.positive : styles.negative}>{formatPLString(value)}</span>
    : <span className={styles.muted}>N/A</span>;
  if (!bets || !bets.length || !bookData?.entries.length) return null;
  const stats = bookData.statistics;
  const bestPos = bookData.bestPosition;
  const worstPos = bookData.worstPosition;
  const breakEvens = new Set(filteredEntries.filter((entry, index) => turnsAt(filteredEntries[index - 1], entry)).map(entry => entry.position));
  // One scale for the whole strip: the plot runs from its largest profit (top) to its largest loss (bottom), and the
  // zero line sits where that split falls, so a loss bar and a profit bar of the same amount are the same height.
  const scaleTop = Math.max(0, ...stripEntries.map(entry => entry.pnl));
  const scaleBottom = Math.min(0, ...stripEntries.map(entry => entry.pnl));
  const span = scaleTop - scaleBottom;
  const upHeight = span ? Math.round((PLOT * scaleTop) / span) : PLOT / 2;
  const downHeight = PLOT - upHeight;
  const barHeight = (pnl: number) => (!span || pnl === 0 ? 0 : Math.max(2, Math.round((Math.abs(pnl) / span) * PLOT)));
  // The top and bottom ticks are dropped when they would sit on the zero tick (a small loss under a big profit); the
  // Best / Worst pills, the tooltips and the table still give those amounts.
  const axisTicks = [
    ...(scaleTop > 0 && upHeight >= TICK_GAP ? [{ key: 'top', at: FLAG, value: scaleTop }] : []),
    { key: 'zero', at: FLAG + upHeight, value: 0 },
    ...(scaleBottom < 0 && downHeight >= TICK_GAP ? [{ key: 'bottom', at: FLAG + PLOT + 1, value: scaleBottom }] : []),
  ];
  // Players with a stake in the outcome at each final score, for the bar's tooltip
  const playersAt = new Map<number, number>();
  playerBreakdown.forEach(player => player.entries.forEach(value => {
    if (value.pnl !== 0) playersAt.set(value.position, (playersAt.get(value.position) ?? 0) + 1);
  }));
  const toggleLabel = isExpanded ? 'Collapse Fancy Book' : 'Expand Fancy Book';
  const columns: DataTableColumn<FancyBookEntry>[] = [
    { key: 'position', header: 'Position', width: 100, cell: entry => <span className={styles.positionCell}>{entry.position}{breakEvens.has(entry.position) && <StatusPill tone="neutral">Break Even</StatusPill>}</span> },
    { key: 'pnl', header: 'Total P/L', align: 'right', width: 150, cell: entry => formatPL(entry.pnl) },
    { key: 'players', header: 'Players', minWidth: 200, cell: entry => {
      const playersAtPosition = Array.from(playerBreakdown.values()).flatMap(player => {
        const playerEntry = player.entries.find(value => value.position === entry.position);
        return playerEntry && playerEntry.pnl !== 0 ? [{ userId: player.userId, userName: player.userName, userFlags: player.userFlags as unknown, pnl: playerEntry.pnl }] : [];
      });
      return <div className={styles.players}>
        {!playersAtPosition.length ? <span className={styles.muted}>No players</span> : playersAtPosition.slice(0, 5).map(player => <Tooltip key={player.userId} content={`${player.userName || 'Unknown'}: ${formatPLString(player.pnl)}`}>
          <span tabIndex={0} className={styles.player}><Avatar name={player.userName} size={22} className={styles.avatar} /><span className={styles.srOnly}>{player.userName || 'Unknown'}</span>{normalizeFlags(player.userFlags).length > 0 && <PlayerFlagIndicator flags={normalizeFlags(player.userFlags)} userId={player.userId} />}</span>
        </Tooltip>)}
        {playersAtPosition.length > 5 && <StatusPill>+{playersAtPosition.length - 5}</StatusPill>}
      </div>;
    } },
  ];
  return <div className={styles.fancy}>
    <div className={styles.fancyHead}>
      <h3 id={titleId} className={styles.fancyTitle}>Player position by final score{selectionName ? <> · <b>{selectionName}</b></> : null}</h3>
      <span className={styles.fancyMeta}>{stats.totalBets} {stats.totalBets === 1 ? 'bet' : 'bets'}
        <Tooltip content={toggleLabel}><IconButton size="sm" label={toggleLabel} icon={isExpanded ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />} aria-expanded={isExpanded} onClick={onToggle} /></Tooltip>
      </span>
    </div>
    {isExpanded && <>
      {stripEntries.length > 0 && <div className={styles.chart}>
        <div className={styles.axis} style={{ height: FLAG + PLOT + 1 }} aria-hidden="true">
          {axisTicks.map(tick => <span key={tick.key} style={{ top: tick.at }}>{compactNumber.format(convertFromWhitelabelCurrency(tick.value))}</span>)}
        </div>
        <ol ref={stripRef} className={styles.strip} aria-labelledby={titleId}>
          {stripEntries.map(entry => {
            const height = barHeight(entry.pnl);
            const fill = height > 0 && <BarMark height={height} up={entry.pnl > 0} />;
            const players = playersAt.get(entry.position) ?? 0;
            const turn = breakEvens.has(entry.position);
            return <Tooltip key={entry.position} content={<span className={styles.tip}><b>{formatPLString(entry.pnl)}</b><span>{`Final score ${entry.position} · ${players} ${players === 1 ? 'player' : 'players'}`}</span></span>}>
              <li tabIndex={0} className={clsx(styles.position, entry.pnl > 0 && styles.profit, entry.pnl < 0 && styles.loss, turn && styles.breakEven)}>
                <span className={styles.flag} style={{ height: FLAG }} aria-hidden="true">{turn && 'Break-even'}</span>
                <span className={styles.above} style={{ height: upHeight }} data-ui-radius="square" aria-hidden="true">{entry.pnl > 0 && fill}</span>
                <span className={styles.below} style={{ height: downHeight }} data-ui-radius="square" aria-hidden="true">{entry.pnl < 0 && fill}</span>
                <span className={styles.score} aria-hidden="true">{entry.position}</span>
                <span className={styles.srOnly}>{`At ${entry.position}: ${formatPLString(entry.pnl)}`}</span>
              </li>
            </Tooltip>;
          })}
        </ol>
      </div>}
      {stripEntries.length < filteredEntries.length && <p className={styles.muted}>{`The bars show ${stripEntries.length} of ${filteredEntries.length} positions, around the break-even.`}</p>}
      <div className={styles.chartFoot}>
        <span className={styles.legend}>
          <span className={styles.key}><LegendKey className={styles.keyWin} />Player wins</span>
          <span className={styles.key}><LegendKey className={styles.keyLose} />Player loses</span>
        </span>
        {((bestPos && bestPos.pnl > 0) || (worstPos && worstPos.pnl < 0)) && <span className={styles.row}>
          {bestPos && bestPos.pnl > 0 && <StatusPill tone="ok">Best: {bestPos.position} → {formatPLString(bestPos.pnl)}</StatusPill>}
          {worstPos && worstPos.pnl < 0 && <StatusPill tone="neg">Worst: {worstPos.position} → {formatPLString(worstPos.pnl)}</StatusPill>}
        </span>}
      </div>
      <DescriptionList className={styles.stats} labelWidth={96} items={[{ term: 'Total Back', value: formatAmount(convertFromWhitelabelCurrency(stats.totalBackStake)) }, { term: 'Total Lay', value: formatAmount(convertFromWhitelabelCurrency(stats.totalLayStake)) }, { term: 'Back Bets', value: stats.backBets }, { term: 'Lay Bets', value: stats.layBets }]} />
      <div className={styles.tools}>
        <SearchField className={styles.find} label="Search position or player" placeholder="Position or player" value={searchText} onChange={setSearchText} />
        <SegmentedControl label="Positions shown" size="sm" value={showFullRange ? 'full' : 'summary'} options={RANGE_OPTIONS} onChange={value => setShowFullRange(value === 'full')} />
      </div>
      <DataTable className={styles.table} label="Fancy book player positions" density="compact" columns={columns} rows={filteredEntries} rowKey={entry => String(entry.position)} width="narrow" pagination={false} empty={<p className={styles.empty}>No positions found</p>} />
    </>}
  </div>;
};

