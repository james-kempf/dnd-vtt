/** Opens a character sheet in its own browser window. Re-opening the same sheet focuses its window. */
export function popOutSheet(campaignId: number, charId: number) {
  window.open(`/c/${campaignId}/sheet/${charId}`, `sheet-${charId}`, 'popup=yes,width=900,height=980,resizable=yes,scrollbars=yes');
}
