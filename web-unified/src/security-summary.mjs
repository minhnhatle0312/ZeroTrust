export function summarize(events, alerts, limit) {
  const sample = events.slice(0, limit)
  const decisions = [0, 0, 0]
  const levels = [0, 0, 0, 0, 0]
  for (const {decision} of sample)
    decisions[decision === 'ALLOW' ? 0 : decision === 'DENY' ? 1 : 2]++
  for (const {severity} of alerts.slice(0, limit)) {
    const index = ['critical','high','medium','low'].indexOf(severity)
    levels[index < 0 ? 4 : index]++
  }
  return {decisions, levels, total: sample.length}
}
