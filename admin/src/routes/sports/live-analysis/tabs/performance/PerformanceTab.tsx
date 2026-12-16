import type { SportsLiveDashboard, SportsLiveKpis } from '../../sportsLiveModel';
import { Card } from '@/ui/components/Card';
import { Stat } from '@/ui/components/Stat';
import { StatStrip } from '@/ui/components/StatStrip';
import { Disclosure } from '@/ui/components/Disclosure';
import { Notice } from '@/ui/components/Notice';
import styles from '../../SportsLive.module.css';
import React from "react";
import { useCurrency } from "@/shared/core/CurrencyContext";
import { DistributionChart } from "../../components/charts/DistributionChart";
import { GaugeChart } from "../../components/charts/GaugeChart";

interface PerformanceTabProps {
  dashboard: SportsLiveDashboard | null;
  headerHeight: number;
  didAnimate: boolean;
}

export const PerformanceTab: React.FC<PerformanceTabProps> = ({
  dashboard,
  headerHeight,
  didAnimate,
}) => {
  void didAnimate;
  void headerHeight;
  const { formatAmount, convertFromWhitelabelCurrency } = useCurrency();

  const kpis: Partial<SportsLiveKpis> = dashboard?.kpis || {};
  const netExposure = kpis.netExposure || 0;
  const totalLiability = kpis.totalLiability || 0;
  const totalStake = kpis.totalStake || 0;
  const avgOdds = kpis.avgOdds || 0;

  // Risk indicators
  const exposureRatio = totalStake > 0 ? (netExposure / totalStake) * 100 : 0;
  const liabilityRatio = totalStake > 0 ? (totalLiability / totalStake) * 100 : 0;

  const getRiskLevel = () => {
    if (Math.abs(netExposure) > totalStake * 0.5) return "high";
    if (Math.abs(netExposure) > totalStake * 0.25) return "medium";
    return "low";
  };

  const riskLevel = getRiskLevel();

  const money = (value: number) => formatAmount(convertFromWhitelabelCurrency(value));
  const backBets = kpis.backBets || 0;
  const layBets = kpis.layBets || 0;
  const totalBets = backBets + layBets;
  return <div className={styles.stack}>
    <Notice tone={riskLevel === 'high' ? 'error' : riskLevel === 'medium' ? 'warn' : 'ok'}
      title={riskLevel === 'high' ? 'High risk exposure detected' : riskLevel === 'medium' ? 'Moderate risk exposure' : 'Low risk exposure'}>
      {riskLevel === 'high' ? `Net exposure (${money(netExposure)}) exceeds 50% of total stake. Consider taking action to balance exposure.` : riskLevel === 'medium' ? `Net exposure (${money(netExposure)}) is between 25-50% of total stake. Monitor closely.` : 'Current exposure levels are within acceptable range.'}
    </Notice>
    <StatStrip label="Performance figures">
      <Stat variant="bare" label="Exposure ratio" value={`${exposureRatio.toFixed(2)}%`} />
      <Stat variant="bare" label="Liability ratio" value={`${liabilityRatio.toFixed(2)}%`} />
      <Stat variant="bare" label="Average odds" value={avgOdds.toFixed(2)} />
      <Stat variant="bare" label="Bets per minute" value={kpis.betsPerMin?.toFixed(1) || '0.0'} />
    </StatStrip>
    <Disclosure title="Insights" summary="Back and lay · Market activity · Exposure">
      <div className={styles.stack}>
        <StatStrip label="Back and lay bets">
          <Stat variant="bare" label="Back bets" value={backBets} />
          <Stat variant="bare" label="Lay bets" value={layBets} />
        </StatStrip>
        <StatStrip label="Market activity">
          <Stat variant="bare" label="Active markets" value={kpis.activeMarkets || 0} />
          <Stat variant="bare" label="Active players" value={kpis.activePlayers || 0} />
          <Stat variant="bare" label="Avg bets per market" value={(kpis.activeMarkets || 0) > 0 ? (totalBets / (kpis.activeMarkets || 1)).toFixed(1) : 0} note="bets" />
          <Stat variant="bare" label="Avg bets per player" value={(kpis.activePlayers || 0) > 0 ? (totalBets / (kpis.activePlayers || 1)).toFixed(1) : 0} note="bets" />
        </StatStrip>
        <StatStrip label="Exposure">
          <Stat variant="bare" label="Gross exposure" value={money(kpis.grossExposure || 0)} />
          <Stat variant="bare" label="Net exposure" value={money(netExposure)} />
          <Stat variant="bare" label="Total liability" value={money(totalLiability)} />
        </StatStrip>
      </div>
    </Disclosure>
    <Card title="Back vs lay distribution">{totalBets > 0
      ? <DistributionChart data={[{ name: 'Back', value: backBets }, { name: 'Lay', value: layBets }]} height={250} type="donut" colors={['var(--blu-ink)', 'var(--red-ink)']} />
      : <p className={styles.muted}>No bet data available</p>}</Card>
    <Card title="Exposure analysis"><GaugeChart value={exposureRatio} max={100} height={250} label="Exposure ratio" formatValue={(value) => `${value.toFixed(1)}%`} /></Card>
  </div>;
};

