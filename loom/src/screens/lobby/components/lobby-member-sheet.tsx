import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { attrs, create } from '@stylexjs/stylex'

import { useTranslation } from '@/i18n'

import type { LobbyMemberSheetProps } from './lobby-screen-types'

// The client's context menu on a party member (rcp-fe-lol-parties), for the owner: promote, kick (which asks first)
// And invite privileges. The Figma draws none, so it's a sheet of the kit's buttons
export function LobbyMemberSheet(props: LobbyMemberSheetProps) {
  const { t } = useTranslation()
  const canInvite = () => {
    return props.member?.allowedInviteOthers ?? false
  }

  return (
    <BottomSheet
      closeLabel={t('common.back')}
      open={props.open}
      title={props.member?.displayName ?? ''}
      onOpenChange={props.onOpenChange}
    >
      <div {...attrs(styles.actions)}>
        <Button style={styles.fullWidth} variant="secondary" onClick={props.onPromote}>
          {t('lobby.memberMenu.promote')}
        </Button>

        <Button style={styles.fullWidth} variant="secondary" onClick={props.onKick}>
          {t('lobby.memberMenu.kickFromParty')}
        </Button>

        <Button
          style={styles.fullWidth}
          variant="secondary"
          onClick={() => {
            props.onSetInvitePrivilege(!canInvite())
          }}
        >
          {t(canInvite() ? 'lobby.memberMenu.revokeInvites' : 'lobby.memberMenu.grantInvites')}
        </Button>
      </div>
    </BottomSheet>
  )
}

const styles = create({
  // Figma: 10 between a sheet's rows
  actions: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  fullWidth: {
    width: '100%',
  },
})
