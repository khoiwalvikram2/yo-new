import { useMaintenanceMode } from '../hooks/useAppSettings'

export default function MaintenanceMode() {
  const { isMaintenance, message } = useMaintenanceMode()

  if (!isMaintenance) {
    return null
  }

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-[color:var(--mb-page)] [font-family:var(--font-inter)]">
      <div className="max-w-md mx-4 px-6 py-8 bg-[color:var(--mb-panel)] border border-[color:var(--mb-line)] text-center">
        <div className="mb-5">
          <div className="inline-flex items-center justify-center w-12 h-12 bg-[color:var(--mb-amber-bg)] mb-4">
            <svg
              className="w-6 h-6 text-[color:var(--mb-amber-ink)]"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
          </div>
          <h1 className="text-xl font-bold text-[color:var(--mb-ink)] mb-2">
            Under Maintenance
          </h1>
          <p className="text-sm leading-relaxed text-[color:var(--mb-muted)]">
            {message || 'We are currently performing scheduled maintenance. Please check back soon.'}
          </p>
        </div>
        <div className="flex items-center justify-center gap-2 text-[13px] text-[color:var(--mb-muted)]">
          <svg
            className="w-4 h-4 animate-spin"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
          <span>We'll be back shortly</span>
        </div>
      </div>
    </div>
  )
}

