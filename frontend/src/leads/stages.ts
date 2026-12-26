import { useEffect, useState } from 'react'

import type { PipelineStage, PipelineStageList } from '../pipeline/types'
import { api } from '../services/api/client'
import { LEAD_STATUSES, STATUS_LABEL, STATUS_TONE } from './types'

/** What the lead screens need to know about one status. Every project can have its own. */
export type StageOption = Pick<PipelineStage, 'key' | 'label' | 'color' | 'is_entry' | 'is_won' | 'is_lost'>

/** Used until a project's own stages are loaded. */
export const DEFAULT_STAGES: StageOption[] = LEAD_STATUSES.map((key) => ({
  key,
  label: STATUS_LABEL[key] ?? key,
  color: '#91829a',
  is_entry: key === 'new',
  is_won: key === 'won',
  is_lost: key === 'lost',
}))

/** The project's pipeline stages in board order. */
export function useProjectStages(projectId: string | null | undefined): StageOption[] {
  const [loaded, setLoaded] = useState<{ projectId: string; items: StageOption[] } | null>(null)
  useEffect(() => {
    if (!projectId) return
    let active = true
    api
      .get<PipelineStageList>(`/api/v1/pipeline-stages?project_id=${encodeURIComponent(projectId)}`)
      .then((result) => {
        if (active) setLoaded({ projectId, items: result.data.items })
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [projectId])
  return loaded && loaded.projectId === projectId && loaded.items.length ? loaded.items : DEFAULT_STAGES
}

export function stageLabel(stages: StageOption[], key: string): string {
  return stages.find((stage) => stage.key === key)?.label ?? STATUS_LABEL[key] ?? key
}

export function stageTone(stages: StageOption[], key: string): { bg: string; color: string } {
  if (STATUS_TONE[key]) return STATUS_TONE[key]
  const color = stages.find((stage) => stage.key === key)?.color ?? '#91829a'
  return { bg: `color-mix(in srgb, ${color} 15%, transparent)`, color: `color-mix(in srgb, ${color} 45%, var(--c-ink))` }
}
