import { LiveWorkspaceHeader, type LiveHeaderProps } from '@/routes/live-analysis/LiveWorkspace'

/** The sports head on the page grammar: Refresh now, Auto-refresh and Fullscreen sit in the toolbar's "…" menu. */
export function HeaderControls(props: LiveHeaderProps) {
  return <LiveWorkspaceHeader {...props} feature="sports" actionsInMenu />
}
