import { ConfirmDialog } from '../../components/common/ConfirmDialog'
import { ApiError } from '../../services/api/errors'

export type DuplicateWarning = { message: string; retry: () => void }

/** The server's "this mobile number is already on another lead" answer, or null for any other error. */
export function duplicateMessage(error: unknown): string | null {
  return error instanceof ApiError && error.code === 'DUPLICATE_LEAD' ? error.message : null
}

export function DuplicateLeadDialog({
  warning,
  busy,
  onClose,
}: {
  warning: DuplicateWarning | null
  busy: boolean
  onClose: () => void
}) {
  return (
    <ConfirmDialog
      open={Boolean(warning)}
      tone="primary"
      title="This number is already saved"
      description={warning ? `${warning.message} Save it again as a separate lead?` : ''}
      confirmLabel="Save anyway"
      loading={busy}
      onCancel={onClose}
      onConfirm={() => warning?.retry()}
    />
  )
}
