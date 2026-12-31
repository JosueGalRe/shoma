import { createSignal } from 'solid-js'

import { BottomSheet } from '@shoma/ui/bottom-sheet'
import { Button } from '@shoma/ui/button'
import { TextField } from '@shoma/ui/text-field'
import { color } from '@shoma/ui/tokens/color.stylex'
import { useToast } from '@shoma/ui/use-toast'
import { attrs, create } from '@stylexjs/stylex'

import { useCreateFriendGroup } from '@/core/lcu/lcu-mutations'
import { createLcuQueryOptions, friendGroupsDescriptor } from '@/core/lcu/queries'
import { useQuery } from '@/core/query'
import { readQueryData } from '@/core/query-utils'
import { useSharedLCUTransport } from '@/core/relay/use-relay-state'
import { useTranslation } from '@/i18n'

import { type FolderNameError, validateFolderName } from '../lib/folder-name'

import type { SheetProps } from '../social-types'

// The client's "Add folder", which the Figma only draws as Social's button: a name, checked as the client checks it, laid
// Out as Add Friend. The new folder comes first in the list
export function AddFolderSheet(props: SheetProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const transport = useSharedLCUTransport()
  const foldersQuery = useQuery(() => {
    return createLcuQueryOptions(friendGroupsDescriptor, transport())
  })
  const createFolder = useCreateFriendGroup()
  const [name, setName] = createSignal('')
  const [error, setError] = createSignal<FolderNameError | null>(null)

  function errorMessage() {
    const problem = error()

    return problem ? t(`social.addFolder.errors.${problem}`) : undefined
  }

  async function submit() {
    const folders = readQueryData(foldersQuery) ?? []
    const problem = validateFolderName(name(), {
      reserved: [t('social.status.riotMobile'), t('social.group.offline'), t('social.group.otherServers')],
      taken: [
        t('social.group.default'),
        ...folders.map((folder) => {
          return folder.name
        }),
      ],
    })

    setError(problem)

    if (problem) {
      return
    }

    try {
      await createFolder.mutate({
        name: name().trim(),
        priority:
          Math.max(
            0,
            ...folders.map((folder) => {
              return folder.priority
            }),
          ) + 1,
      })
    } catch {
      toast.add({ title: t('social.addFolder.failed'), type: 'error' })

      return
    }

    setName('')
    props.onOpenChange(false)
    toast.add({ title: t('social.addFolder.created'), type: 'success' })
  }

  return (
    <BottomSheet
      closeLabel={t('common.back')}
      finalFocus={props.opener}
      open={props.open}
      title={t('social.addFolder.title')}
      onOpenChange={props.onOpenChange}
    >
      <form
        {...attrs(styles.content)}
        onSubmit={(event) => {
          event.preventDefault()

          if (name().trim() !== '' && !createFolder.isPending) {
            void submit()
          }
        }}
      >
        <TextField
          autocomplete="off"
          clearLabel={t('common.clear')}
          error={errorMessage()}
          label={t('social.addFolder.name')}
          placeholder={t('social.addFolder.namePlaceholder')}
          value={name()}
          onValueChange={(value) => {
            setName(value)
            setError(null)
          }}
        />

        <hr {...attrs(styles.divider)} />

        <Button disabled={name().trim() === '' || createFolder.isPending} type="submit">
          {t('social.addFolder.submit')}
        </Button>
      </form>
    </BottomSheet>
  )
}

const styles = create({
  // Add Friend's: 16 between the field, the line and the button
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  divider: {
    borderStyle: 'none',
    borderTopColor: color.text,
    borderTopStyle: 'solid',
    borderTopWidth: 1,
    margin: 0,
  },
})
