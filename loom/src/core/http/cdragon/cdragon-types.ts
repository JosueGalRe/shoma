export interface LocalizedQueueCopy {
  readonly description: string
  readonly id: number
  readonly name: string
  readonly shortName: string
}

export interface LocalizedMapCopy {
  readonly description: string
  readonly id: number
  readonly name: string
}

export interface LocalizedSpellCopy {
  readonly description: string
  readonly id: number
  readonly name: string
}

export interface LocalizedPerkCopy {
  readonly id: number
  readonly longDesc: string
  readonly name: string
  readonly recommendationDescriptor: string
  readonly shortDesc: string
}

export interface LocalizedPerkStyleCopy {
  readonly id: number
  readonly name: string
}
