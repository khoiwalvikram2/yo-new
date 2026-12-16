import { Navigate } from 'react-router-dom'
import { useAppSettings } from '../hooks/useAppSettings'

type FeatureKey = 'sportsEnabled' | 'casinoEnabled' | 'matkaEnabled' | 'agentsEnabled' | 'referralsEnabled' | 'bonusesEnabled'

type RequireFeatureProps = {
  children: React.ReactNode
  /** One feature, or a list of which any one is enough (My Bets: sports or matka). */
  feature: FeatureKey | readonly FeatureKey[]
  fallback?: React.ReactNode
}

export default function RequireFeature({ children, feature, fallback }: RequireFeatureProps) {
  const { parsedSettings, isLoading } = useAppSettings()

  // Wait for settings to load before checking feature flag
  if (isLoading) {
    // Return null or a loading state while settings are loading
    // This prevents premature redirects
    return null
  }

  const keys: readonly FeatureKey[] = typeof feature === 'string' ? [feature] : feature
  const isEnabled = keys.some(key => parsedSettings.features[key] ?? false)

  if (!isEnabled) {
    if (fallback) {
      return <>{fallback}</>
    }
    return <Navigate to="/" replace />
  }

  return <>{children}</>
}

