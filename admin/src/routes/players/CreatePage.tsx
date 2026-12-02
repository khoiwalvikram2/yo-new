import { useState } from 'react'
import { useMutation, gql } from '@apollo/client'
import { useAuthStore } from '@/shared/core/authStore'
import { RBACGuard } from '@/shared/core/RBACGuard'
import AgentCreatePlayerPage from './AgentCreatePlayerPage'
import { PlayerCreateForm } from './PlayerCreateForm'
import { adminPlayerInput, type PlayerCreateValues } from './playerCreateModel'

const CreatePlayerMutation = /* GraphQL */ `
  mutation CreatePlayer($input: CreatePlayerInput!) {
    createPlayer(input: $input) {
      success
      message
      user { id name email phone username }
    }
  }
`;

export default function CreatePlayerPage() {
  const agent = useAuthStore((state) => state.agent)
  if (agent) return <AgentCreatePlayerPage />
  return <RBACGuard required={[{ domain: 'players.create', actions: ['view', 'create'] }]}><AdminPlayerCreateContent /></RBACGuard>
}
function AdminPlayerCreateContent() {
  const [createPlayer] = useMutation(gql`${CreatePlayerMutation}`)
  const [revision, setRevision] = useState(0)
  async function save(values: PlayerCreateValues) {
    // A refusal is thrown to the form, which shows the server's reason under the button. A second, vaguer
    // "Failed to create player" toast on top of it said less and said it twice.
    const result = await createPlayer({ variables: { input: adminPlayerInput(values) } })
    if (!result.data?.createPlayer?.success) throw new Error(result.data?.createPlayer?.message || 'Failed to create player. Please try again.')
    // No banner and no toast here: the API client's notification link already shows the mutation's own success
    // message (owner, 2026-11-18: the green "created successfully" strip above the form is gone). The form
    // starts over, ready for the next player.
    setRevision((value) => value + 1)
  }
  // After a create the old form (and the button that was pressed) is gone: the new one takes focus.
  return <PlayerCreateForm key={revision} onSave={save} focusFirstField={revision > 0} />
}
