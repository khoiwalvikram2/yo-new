import { useState } from 'react'
import { Badge } from '@/ui/components/Badge'
import { useAdminSupportClient, useSupportNeedsWhitelabel } from '@/shared/core/useAdminSupportClient'
import { RBACGuard } from '@/shared/core/RBACGuard'
import { EmptyState } from '@/ui/components/EmptyState'
import { MenuItem } from '@/ui/components/Menu'
import { Page } from '@/ui/components/Page'
import { PageHeader } from '@/ui/components/PageHeader'
import { StatusPill } from '@/ui/components/StatusPill'
import { Switch } from '@/ui/components/Switch'
import { SupportInbox,SupportSettings } from '../../../../ui-shared/support/SupportChat'
import type { SupportInboxHeader } from '../../../../ui-shared/support/SupportChat'
import type { ChatConversation } from '../../../../shared/src/support/contracts'
import { sentenceCase } from '../bonus-awards/bonusAwardsLabels'
// After SupportChat so its overrides of support-chat.css come later when specificity ties.
import styles from './LiveChat.module.css'

/** The inbox head in the admin toolbar: the unread count on the second line, the socket state beside the actions,
 *  availability as the one control, settings and refresh in the "…" menu. */
function inboxHeader(h: SupportInboxHeader) {
  return <PageHeader
    title="Live chat"
    sub={`Support · ${h.unreadTotal} unread`}
    meta={<StatusPill tone={h.status==='Connected'?'ok':h.status==='Reconnecting'?'warn':'neutral'}>{h.status}</StatusPill>}
    actions={h.toggleAvailability?<Switch checked={h.available} onChange={h.toggleAvailability} label="Available"/>:null}
    menu={<>{h.openSettings&&<MenuItem onSelect={h.openSettings}>Chat settings</MenuItem>}<MenuItem onSelect={h.refresh}>Refresh</MenuItem></>}
  />
}

/** The open conversation's second line: the topic and the player type; the status is the pill beside it. */
function threadMeta(chat: ChatConversation) {
  return <span className={styles.meta}>{chat.topic}<Badge label={sentenceCase(chat.playerType)}/></span>
}

export default function LiveChatPage(){
  const client=useAdminSupportClient()
  // A Super Admin with no whitelabel chosen has no inbox: the inbox is not mounted, so nothing is requested.
  const needsWhitelabel=useSupportNeedsWhitelabel()
  const [settings,setSettings]=useState(false)
  const back=()=>setSettings(false)
  return <RBACGuard required={[{domain:'support.chat',actions:['view']}]}><Page maxWidth="wide"><div className={styles.chat}>
    {needsWhitelabel?<><PageHeader title="Live chat"/><EmptyState role="status" title="Select a whitelabel" description="Live chat is kept per whitelabel: switch to Whitelabel mode and choose a site."/></>
    :settings?<><PageHeader title="Chat settings" back={{label:'Back to inbox',onClick:back}}/><SupportSettings client={client} onBack={back} hideHeader/></>
    :<SupportInbox client={client} onSettings={()=>setSettings(true)} renderHeader={inboxHeader} renderThreadMeta={threadMeta}/>}
  </div></Page></RBACGuard>
}
