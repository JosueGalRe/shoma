import { createFileRoute } from '@tanstack/react-router'

import { connectSearchSchema } from '@/features/connect/connect-utils'

import { IndexRouteComponent } from './-route-component'

export const Route = createFileRoute('/')({
  component: IndexRouteComponent,
  validateSearch: connectSearchSchema,
})
