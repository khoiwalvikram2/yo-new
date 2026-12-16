import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useFeatureFlags } from '../../hooks/useAppSettings'
import { useAppSettings } from '../../lib/app-settings'
import Banners from '../Banners'
import { NovaMatchDesk } from './NovaWorkspace'
import NovaExchangeHome from './exchange-home/NovaExchangeHome'
import PopularNavigation from './exchange-home/PopularNavigation'
import MatkaStrip from './exchange-home/MatkaStrip'

export default function NovaHome() {
  const features = useFeatureFlags()
  const { advertisements } = useAppSettings()
  const { t } = useTranslation()

  // The exchange home carries the casino rows too (Casino Lounge, live casino, slots, providers), so it is the home
  // whenever sports OR casino is on; with sports off it simply leaves the match cards out (owner 2026-12-05).
  // Only a whitelabel with neither gets the account home.
  if (!features.sportsEnabled && !features.casinoEnabled) {
    return <div className="nova-home nova-center-home nova-center-account">
      {advertisements.some(ad => ad.image) && <section className="nova-promotions nova-home-banners" aria-label={t('nova.platformPromotions')}><Banners /></section>}
      <PopularNavigation />
      <header className="nova-page-heading nova-page-heading-simple" data-page-header="title-only">
        <h1>{t('nova.findFavourite')}</h1>
      </header>
      <div className="nova-home-grid nova-home-grid-account">
        <div className="nova-home-main">
          <section className="nova-hero nova-hero-account" aria-label={t('nova.platformDiscovery')}>
            <div className="nova-hero-copy">
              <span className="nova-eyebrow"><span className="nova-status-dot" /> {t('nova.homeGround')}</span>
              <h2>{t('nova.yourSpace')}<br /><em>{t('nova.yourWay')}</em></h2>
              <p>{t('nova.accountHeroCopy')}</p>
              <Link to="/settings" className="nova-button">{t('nova.yourAccount')} <ArrowRight size={18} /></Link>
            </div>
            <span className="nova-hero-caption">{t('nova.generalCaption')}</span>
          </section>
          {features.matkaEnabled && <MatkaStrip />}
        </div>
        <NovaMatchDesk />
      </div>
    </div>
  }

  return <div className="nova-home nova-center-home nova-ex-home">
    <NovaExchangeHome />
  </div>
}
