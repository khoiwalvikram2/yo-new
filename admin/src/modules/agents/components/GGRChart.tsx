import { Card } from '@/ui/components/Card'
import { LoadingState } from '@/ui/components/LoadingState'
import { EmptyState } from '@/ui/components/EmptyState'
import { Notice } from '@/ui/components/Notice'
import { GGR_PRODUCT_SERIES, ggrChartRows, type GgrResult } from '../agentHomeModel'
import { useProductsOn } from '@/shared/core/moduleAccessStore'
import type { ProductModule } from '@/shared/core/adminModules'
import styles from '../AgentHome.module.css'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts'
import { useQuery, gql } from '@apollo/client'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { useFormatDate } from '@/shared/core/useFormatDate'
import { toChartNumber } from '@/lib/chartValue'

const GGR_TRENDS_QUERY = gql`
  query GGRTrends($agentId: ID!, $periodFrom: String!, $periodTo: String!) {
    reporting {
      ggrTrends(agentId: $agentId, periodFrom: $periodFrom, periodTo: $periodTo) {
        date
        sportsGGR
        casinoGGR
        matkaGGR
        totalGGR
      }
    }
  }
`

interface GGRChartProps {
  agentId: string
  periodFrom: string
  periodTo: string
  height?: number
}

/* Each product's line keeps its own colour slot whichever products are on. */
const PRODUCT_LINE: Record<ProductModule, { className: string; stroke: string }> = {
  sports: { className: styles.series0, stroke: 'var(--h-blu)' },
  casino: { className: styles.series1, stroke: 'var(--h-red)' },
  matka: { className: styles.series2, stroke: 'var(--h-grn)' },
}

export default function GGRChart({ agentId, periodFrom, periodTo, height = 300 }: GGRChartProps) {
  const { formatAmount, convertFromWhitelabelCurrency, getCurrencySymbol } = useCurrency()
  const { formatDate } = useFormatDate()
  const products = useProductsOn()
  const { data, loading, error } = useQuery<GgrResult>(GGR_TRENDS_QUERY, {
    variables: { agentId, periodFrom, periodTo },
    skip: !agentId,
  })

  if (loading && !data) return <Card title="GGR Trends Over Time"><LoadingState label="Loading chart" height={height} /></Card>
  if (error) return <Card><Notice tone="error" title="Chart unavailable">{error.message}</Notice></Card>
  if (!data?.reporting?.ggrTrends?.length) return <Card><EmptyState title="No GGR data available for this period" /></Card>

  const trends = data.reporting.ggrTrends

  const chartData = ggrChartRows(trends, products, (date) => formatDate(date, 'MMM d'))

  return (
    <Card title="GGR Trends Over Time">
      <div className={styles.chart}><ResponsiveContainer width="100%" height={height}>
        <LineChart data={chartData}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="date" />
          <YAxis tickFormatter={(value) => `${getCurrencySymbol()}${(value / 1000).toFixed(0)}k`} />
          <Tooltip
            formatter={(value) => formatAmount(convertFromWhitelabelCurrency(toChartNumber(value)))}
          />
          <Legend />
          {products.map((product) => (
            <Line key={product} type="monotone" dataKey={GGR_PRODUCT_SERIES[product].name} className={PRODUCT_LINE[product].className} stroke={PRODUCT_LINE[product].stroke} fill="none" strokeWidth={2} />
          ))}
          <Line type="monotone" dataKey="Total GGR" className={styles.series3} stroke="var(--h-vio)" fill="none" strokeWidth={3} />
        </LineChart>
      </ResponsiveContainer></div>
    </Card>
  )
}

