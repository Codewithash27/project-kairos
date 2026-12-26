import type { ImportResult } from '../leads/import-api'

const SHOWN = 10

function count(number: number, one: string, many: string) {
  return `${number} ${number === 1 ? one : many}`
}

/** What Kai says once an Excel is imported. The preview already showed every row, so the list is cut. */
export function importSummary(result: ImportResult, projectName: string) {
  const lines = [
    result.created > 0
      ? `**${count(result.created, 'lead', 'leads')}** added to ${projectName}.`
      : `No new leads were added to ${projectName}.`,
  ]
  const repeats = result.repeat_enquiries.length
  if (repeats > 0) {
    lines.push(`${count(repeats, 'person', 'people')} asked again. It is in the history of the lead you already have.`)
  }
  if (result.errors.length > 0) {
    lines.push(`${count(result.errors.length, 'row was', 'rows were')} left out:`)
    for (const item of result.errors.slice(0, SHOWN)) {
      lines.push(`- Row ${item.row}${item.name ? `, ${item.name}` : ''}: ${item.message}`)
    }
    if (result.errors.length > SHOWN) lines.push(`And ${result.errors.length - SHOWN} more.`)
  }
  return lines.join('\n')
}
