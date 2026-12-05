import { useState } from 'react'
import { gql, useMutation } from '@apollo/client'
import { notify } from '@/shared/services/notification'
import type { Player } from '@/shared/types/player'
import { Button } from '@/ui/components/Button'
import { Dialog } from '@/ui/components/Dialog'
import { Notice } from '@/ui/components/Notice'
import { Textarea } from '@/ui/components/Textarea'
import styles from '../PlayersSearch.module.css'

const UpdatePlayerRemarkMutation = gql`
  mutation UpdatePlayerRemark($userId: ID!, $remark: String) {
    updatePlayerRemark(userId: $userId, remark: $remark) {
      success
      message
      user { id remark }
    }
  }
`

/** The admin's remark on a player. A blank remark clears it; a refusal keeps the draft. Mount it with the player's
 *  id as its key, so each player starts from its own remark. */
export function RemarkDialog({ player, onClose, onSaved }: { player: Player | null; onClose: () => void; onSaved: () => void }) {
  const [value, setValue] = useState(player?.remark ?? '')
  const [error, setError] = useState('')
  const [updateRemark, { loading }] = useMutation(UpdatePlayerRemarkMutation)
  async function save() {
    if (!player || loading) return
    setError('')
    try {
      const { data } = await updateRemark({ variables: { userId: player.id, remark: value.trim() || null } })
      if (!data?.updatePlayerRemark?.success) throw new Error(data?.updatePlayerRemark?.message || 'Could not update remark')
      notify.success(data.updatePlayerRemark.message || 'Remark updated', 'Remark updated')
      onClose(); onSaved()
    } catch (cause) { const message = cause instanceof Error ? cause.message : 'Could not update remark'; setError(message); notify.error(message, 'Update failed') }
  }
  return <Dialog title="Update Remark" open={!!player} onOpenChange={next => { if (!next && !loading) onClose() }} dismissible={!loading}
    footer={<><Button disabled={loading} onClick={onClose}>Cancel</Button><Button variant="primary" loading={loading} onClick={() => void save()}>Save</Button></>}>
    <div className={styles.stack}>
      <p className={styles.secondary}>Player: <strong>{player?.name || player?.username || player?.id}</strong></p>
      <Textarea label="Remark" value={value} onChange={setValue} rows={4} maxLength={512} showCount placeholder="Enter remark (visible in player list)..." disabled={loading} />
      {error && <Notice tone="error" live="assertive">{error}</Notice>}
    </div>
  </Dialog>
}
