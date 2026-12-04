import { useState } from 'react'
import { Button } from '@/ui/components/Button'
import { ConfirmDialog } from '@/ui/components/ConfirmDialog'
import { Dialog } from '@/ui/components/Dialog'
import { Drawer } from '@/ui/components/Drawer'
import { toast } from '@/ui/components/toast'
import { KitSection, type KitSectionMeta } from '../KitSection'
import styles from '../KitPreviewPage.module.css'

/* eslint-disable-next-line react-refresh/only-export-components */
export const meta: KitSectionMeta = { id: 'overlays', title: 'Dialogs, drawer and toasts', order: 60 }

export default function OverlaysSection() {
  const [dialog, setDialog] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [drawer, setDrawer] = useState(false)

  return (
    <KitSection id={meta.id} title={meta.title} note="All three are modal or float above the page. On a phone the drawer is a bottom sheet (grab the bar to make it taller) and dialog buttons stack.">
      <div className={styles.row}>
        <span className={styles.label}>Open</span>
        <Button onClick={() => setDialog(true)}>Dialog</Button>
        <Button onClick={() => setConfirm(true)}>Danger confirm</Button>
        <Button onClick={() => setDrawer(true)}>Drawer</Button>
        <Button
          onClick={() => toast({ message: 'Bet voided', tone: 'ok', action: { label: 'Undo', onClick: () => {} }, countdown: true })}
        >
          Countdown toast
        </Button>
      </div>

      <Dialog
        open={dialog}
        onOpenChange={setDialog}
        title="Hold this deposit?"
        description="The player is told it is being checked."
        size="sm"
        footer={
          <>
            <Button size="lg" onClick={() => setDialog(false)}>Cancel</Button>
            <Button size="lg" variant="primary" onClick={() => setDialog(false)}>Hold</Button>
          </>
        }
      >
        Held deposits stay out of the balance until someone clears them.
      </Dialog>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Reject this deposit?"
        description="The player cannot undo this."
        tone="danger"
        confirmLabel="Reject"
        onConfirm={() => {}}
      />
      <Drawer
        open={drawer}
        onOpenChange={setDrawer}
        title="Deposit request"
        sub="Player and payment details"
        size="sm"
        footer={<Button size="lg" variant="primary" onClick={() => setDrawer(false)}>Approve</Button>}
      >
        <p style={{ margin: 0 }}>UTR 88341011, Rs 1,250.50, HDFC Bank.</p>
      </Drawer>
    </KitSection>
  )
}
