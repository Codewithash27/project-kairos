export type LeadStatus =
  | 'new'
  | 'contacted'
  | 'in_progress'
  | 'qualified'
  | 'won'
  | 'lost'
  | 'nurture'
  | 'unqualified'
  | (string & {})
export type LeadPriority = 'low' | 'medium' | 'high'

export interface Lead {
  id: string
  company_id: string
  project_id: string | null
  project_name: string | null
  lead_number: string
  full_name: string
  mobile: string
  alternate_mobile: string | null
  email: string | null
  company_name: string | null
  city: string | null
  address: string | null
  requirement: string | null
  expected_value: string | null
  /** What the customer really ordered for. Asked when the lead is won. */
  order_amount: string | null
  won_at: string | null
  won_by_id: string | null
  enquiry_date: string | null
  reference_name: string | null
  call_summary: string | null
  lead_source: string | null
  owner_id: string
  owner_name: string | null
  created_by_id: string
  status: LeadStatus
  priority: LeadPriority
  plan_step: string
  next_followup_at: string | null
  extra_values: Record<string, unknown>
  is_deleted: boolean
  created_at: string
  updated_at: string
}

export interface LeadProjectOption {
  id: string
  name: string
  code: string
  company_id: string
  company_name: string
}

export const LEAD_SOURCES = [
  'Website',
  'WhatsApp',
  'WhatsApp Ads',
  'Instagram',
  'Facebook',
  'Referral',
  'Reference',
  'Walk-in',
  'Phone call',
  'Google',
  'Campaign',
  'Other',
] as const

export interface LeadList {
  items: Lead[]
  total: number
}

export const LEAD_STATUSES: LeadStatus[] = [
  'new',
  'contacted',
  'in_progress',
  'qualified',
  'won',
  'lost',
  'nurture',
]
export const LEAD_PRIORITIES: LeadPriority[] = ['high', 'medium', 'low']

export const STATUS_LABEL: Record<string, string> = {
  new: 'New',
  contacted: 'Contacted',
  in_progress: 'In Progress',
  qualified: 'Qualified',
  won: 'Won',
  lost: 'Lost',
  nurture: 'Nurture',
  unqualified: 'Unqualified',
}

export const PRIORITY_LABEL: Record<LeadPriority, string> = {
  high: 'Hot',
  medium: 'Warm',
  low: 'Cold',
}

export const PRIORITY_TONE: Record<LeadPriority, { bg: string; color: string }> = {
  high: { bg: 'color-mix(in srgb, var(--c-late) 14%, transparent)', color: 'var(--c-late)' },
  medium: { bg: 'color-mix(in srgb, var(--c-warm) 14%, transparent)', color: 'var(--c-warm)' },
  low: { bg: 'var(--c-raise)', color: 'var(--c-soft)' },
}

export const STATUS_TONE: Record<string, { bg: string; color: string }> = {
  new: { bg: 'color-mix(in srgb, var(--c-info) 14%, transparent)', color: 'var(--c-info)' },
  contacted: { bg: 'color-mix(in srgb, var(--c-main) 16%, transparent)', color: 'var(--c-main)' },
  in_progress: { bg: 'color-mix(in srgb, var(--c-warm) 14%, transparent)', color: 'var(--c-warm)' },
  qualified: { bg: 'color-mix(in srgb, var(--c-teal) 14%, transparent)', color: 'var(--c-teal)' },
  won: { bg: 'color-mix(in srgb, var(--c-good) 18%, transparent)', color: 'var(--c-good)' },
  lost: { bg: 'color-mix(in srgb, var(--c-late) 14%, transparent)', color: 'var(--c-late)' },
  nurture: { bg: 'color-mix(in srgb, var(--c-violet) 14%, transparent)', color: 'var(--c-violet)' },
  unqualified: { bg: 'var(--c-raise)', color: 'var(--c-soft)' },
}
