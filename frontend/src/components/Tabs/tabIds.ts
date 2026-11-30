/** Ids that connect a tab with its panel (aria-controls, aria-labelledby). */
export function tabId(prefix: string, id: string) {
  return `${prefix}-tab-${id}`
}

export function panelId(prefix: string, id: string) {
  return `${prefix}-panel-${id}`
}
