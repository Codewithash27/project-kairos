import { api } from '../services/api/client'
import { ApiError } from '../services/api/errors'
import type { ColumnChoice, ImportTarget, UnknownColumn } from './components/ImportColumns'
import type { ImportPreview } from './components/ImportPreviewTable'

export type ImportCheck = {
  rows: number
  is_cut: boolean
  matched: string[]
  columns: UnknownColumn[]
  targets: ImportTarget[]
  can_add_fields: boolean
}

export type ImportResult = {
  created: number
  skipped: number
  errors: { row: number; message: string; name?: string | null }[]
  repeat_enquiries: { row: number; lead_number: string; owner_name: string; is_closed: boolean }[]
}

export type ImportPlan = {
  file: File
  projectId: string
  ownerIds: string[]
  choices: Record<number, ColumnChoice>
}

/** Two choices of "Give leads to" that are not a person. */
export const IN_TURN = '#turn'
export const WITH_ME = '#me'
export const IMPORT_FILES =
  '.xlsx,.xlsm,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export function messageOf(error: unknown, fallback = 'Could not read this file. Check it and try again.') {
  return error instanceof ApiError ? error.message : fallback
}

function formBody({ file, projectId, ownerIds, choices }: ImportPlan) {
  const body = new FormData()
  body.append('project_id', projectId)
  body.append('file', file)
  if (ownerIds[0] === IN_TURN) body.append('share_in_turn', 'true')
  else if (ownerIds[0] !== WITH_ME) for (const id of ownerIds) body.append('owner_ids', id)
  body.append(
    'columns',
    JSON.stringify(Object.entries(choices).map(([index, choice]) => ({ index: Number(index), ...choice }))),
  )
  return body
}

export async function checkImport(projectId: string, file: File) {
  const body = new FormData()
  body.append('project_id', projectId)
  body.append('file', file)
  const { data } = await api.postForm<ImportCheck>('/api/v1/leads/import/check', body)
  return { check: data, choices: Object.fromEntries(data.columns.map((column) => [column.index, column.suggestion])) }
}

export async function previewImport(plan: ImportPlan) {
  return (await api.postForm<ImportPreview>('/api/v1/leads/import/preview', formBody(plan))).data
}

export async function runImport(plan: ImportPlan) {
  return api.postForm<ImportResult>('/api/v1/leads/import', formBody(plan))
}

/** Fields every lead needs that no column fills yet. */
export function missingTargets(check: ImportCheck | null, choices: Record<number, ColumnChoice>) {
  const taken = new Set(
    Object.values(choices)
      .filter((choice) => choice.action === 'use')
      .map((choice) => choice.target),
  )
  return check?.targets.filter((target) => target.is_required && !taken.has(target.key)) ?? []
}

export function isUnnamed(choice: ColumnChoice) {
  return choice.action === 'new' && (choice.label ?? '').trim().length < 2
}
