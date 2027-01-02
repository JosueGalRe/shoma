// Only the gaps beside the focused crest need room for the wings.
export function slotOffset(index: number, focusedSlot: number): number {
  const distance = index - focusedSlot

  return distance * 104 + Math.sign(distance) * (132 - 104)
}
