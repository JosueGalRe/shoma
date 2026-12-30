import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Checkbox } from '@shoma/ui/checkbox'
import { Radio, RadioGroup } from '@shoma/ui/radio-group'
import { color } from '@shoma/ui/tokens/color.stylex'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import { useChatSettings } from '../hooks/use-chat-settings'

import type { SheetProps } from '../social-types'

// Figma "Options" (99:3642): the client's own friend list options, saved to the client as they change
export function SocialOptionsSheet(props: SheetProps) {
  const { t } = useTranslation()
  const chatSettings = useChatSettings()

  return (
    <BottomSheet
      closeLabel={t('common.back')}
      finalFocus={props.opener}
      open={props.open}
      title={t('social.options.title')}
      onOpenChange={props.onOpenChange}
    >
      <RadioGroup
        aria-label={t('social.options.sort')}
        disabled={!chatSettings.canSave}
        style={styles.group}
        value={chatSettings.settings.sortBy}
        onValueChange={(value) => {
          if (value === 'alphabetical' || value === 'availability') {
            chatSettings.update({ sortBy: value })
          }
        }}
      >
        <Radio label={t('social.options.sortAlphabetical')} value="alphabetical" />

        <Radio label={t('social.options.sortStatus')} value="availability" />
      </RadioGroup>

      <hr {...attrs(styles.divider)} />

      <Checkbox
        checked={chatSettings.settings.chatGBG}
        disabled={!chatSettings.canSave}
        label={t('social.options.groupGames')}
        onCheckedChange={(chatGBG) => {
          chatSettings.update({ chatGBG })
        }}
      />

      {/* Grouping by game takes Riot Mobile and offline friends out too, so the client shows both ticked */}
      <Checkbox
        checked={chatSettings.settings.chatGroupMobile || chatSettings.settings.chatGBG}
        disabled={!chatSettings.canSave || chatSettings.settings.chatGBG}
        label={t('social.options.groupMobile')}
        onCheckedChange={(chatGroupMobile) => {
          chatSettings.update({ chatGroupMobile })
        }}
      />

      <Checkbox
        checked={chatSettings.settings.chatGroupOffline || chatSettings.settings.chatGBG}
        disabled={!chatSettings.canSave || chatSettings.settings.chatGBG}
        label={t('social.options.groupOffline')}
        onCheckedChange={(chatGroupOffline) => {
          chatSettings.update({ chatGroupOffline })
        }}
      />
    </BottomSheet>
  )
}

const styles = create({
  divider: {
    borderStyle: 'none',
    borderTopColor: color.text,
    borderTopStyle: 'solid',
    borderTopWidth: 1,
    margin: 0,
  },
  // Figma: 10 between the options, as between the sheet's rows
  group: {
    gap: 10,
  },
})
