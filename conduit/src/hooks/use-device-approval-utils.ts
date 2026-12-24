import type { DeviceApprovalRequest } from '../app-types'

export const addApproval = (approvals: DeviceApprovalRequest[], request: DeviceApprovalRequest) => {
  return [...removeApproval(approvals, request.approvalId), request]
}

export const removeApproval = (approvals: DeviceApprovalRequest[], approvalId: string) => {
  return approvals.filter((approval) => {
    return approval.approvalId !== approvalId
  })
}
