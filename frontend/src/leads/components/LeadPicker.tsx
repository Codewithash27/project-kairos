import { Autocomplete, TextField } from '@mui/material'
import { useEffect, useState } from 'react'

import { useDebounced } from '../../hooks/useDebounced'
import { api } from '../../services/api/client'
import type { Lead, LeadList } from '../types'

type Props = { projectId: string; value: Lead | null; onChange: (lead: Lead | null) => void }

/** Finds one open lead by name, number or mobile. Searches on the server, so every lead can be found. */
export function LeadPicker({ projectId, value, onChange }: Props) {
  const [text, setText] = useState('')
  const term = useDebounced(text.trim())
  const [options, setOptions] = useState<Lead[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let active = true
    const params = new URLSearchParams({ limit: '20', exclude_lost: 'true' })
    if (projectId) params.set('project_id', projectId)
    // After a choice the box holds the lead's label, which is not a search.
    if (term && !(value && term === label(value))) params.set('search', term)
    setLoading(true)
    api
      .get<LeadList>(`/api/v1/leads?${params}`)
      .then((result) => {
        if (active) setOptions(result.data.items)
      })
      .catch(() => {
        if (active) setOptions([])
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [projectId, term, value])

  return (
    <Autocomplete
      options={options}
      value={value}
      loading={loading}
      filterOptions={(items) => items}
      getOptionLabel={label}
      getOptionKey={(lead) => lead.id}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      noOptionsText="No open lead found"
      onChange={(_event, lead) => onChange(lead)}
      onInputChange={(_event, next) => setText(next)}
      renderInput={(params) => (
        <TextField {...params} label="Related lead" required placeholder="Name, mobile or lead number" />
      )}
    />
  )
}

function label(lead: Lead): string {
  return `${lead.full_name} · ${lead.lead_number}`
}
