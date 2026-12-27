import { array, fallback, type InferOutput, object, optional, string } from 'valibot'

import { finiteNumber, parseObjectOrNull, parseOrNull, unknownArray } from './base'

const AbilitySchema = object({
  abilityIconPath: fallback(string(), ''),
  // HTML. `dynamicDescription` has tokens only the game resolves
  description: fallback(string(), ''),
  name: string(),
})
const SpellSchema = object({ ...AbilitySchema.entries, spellKey: string() })
const ChampionAbilitiesSchema = object({
  id: finiteNumber,
  name: string(),
  passive: AbilitySchema,
  spellbookOverride: fallback(optional(unknownArray), undefined),
  spells: array(SpellSchema),
  squarePortraitPath: fallback(string(), ''),
  title: fallback(string(), ''),
})

const SPELL_KEYS = ['q', 'w', 'e', 'r'] as const

export type AbilityKey = 'passive' | (typeof SPELL_KEYS)[number]

export interface Ability {
  description: string
  iconPath: string
  key: AbilityKey
  name: string
  // What it becomes, as each of Hwei's subjects: 'qq', 'qw', 'qe'
  variants: { description: string; key: string; name: string }[]
}

export interface ChampionAbilities {
  abilities: Ability[]
  id: number
  name: string
  portraitPath: string
  title: string
}

function parseVariants(content: unknown): Ability['variants'] {
  return (parseOrNull(unknownArray, content) ?? []).flatMap((entry) => {
    const spell = parseObjectOrNull(SpellSchema, entry)

    return spell ? [{ description: spell.description, key: spell.spellKey, name: spell.name }] : []
  })
}

function toAbility(key: AbilityKey, ability: InferOutput<typeof AbilitySchema>, variants: Ability['variants']): Ability {
  return { description: ability.description, iconPath: ability.abilityIconPath, key, name: ability.name, variants }
}

// A champion's passive and its spells, by key and in the keyboard's order
export function parseChampionAbilities(content: unknown): ChampionAbilities | null {
  const champion = parseObjectOrNull(ChampionAbilitiesSchema, content)

  if (!champion) {
    return null
  }

  return {
    abilities: [
      toAbility('passive', champion.passive, []),
      ...SPELL_KEYS.flatMap((key, index) => {
        const spell = champion.spells.find(({ spellKey }) => {
          return spellKey.toLowerCase() === key
        })

        return spell ? [toAbility(key, spell, parseVariants(champion.spellbookOverride?.[index]))] : []
      }),
    ],
    id: champion.id,
    name: champion.name,
    portraitPath: champion.squarePortraitPath,
    title: champion.title,
  }
}
