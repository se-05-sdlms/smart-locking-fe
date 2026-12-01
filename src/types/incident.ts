// Operator & Admin incident management types.
// `*Dto` mirror smart-locking-be (Application/DTOs/Incidents, numeric enums);
// the rest are UI view models produced by incident-service.

/** `IncidentStatus`: 0 Open, 1 Investigating, 2 Resolved, 3 Escalated. */
export type IncidentStatusDto = 0 | 1 | 2 | 3;
/** `IncidentSource`: 0 Resident, 1 Shipper, 2 Guest, 3 System. */
export type IncidentSourceDto = 0 | 1 | 2 | 3;
/** `IncidentHandlingMode`: 0 Remote, 1 RemoteThenOnSite, 2 OnSiteRequired. */
export type IncidentHandlingModeDto = 0 | 1 | 2;
/** `IncidentWorkflowStage`: 0..8 */
export type IncidentWorkflowStageDto = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
/** `LockerDispatchStatus`: 0 Queued, 1 EnRoute, 2 OnSite, 3 Completed, 4 Cancelled. */
export type LockerDispatchStatusDto = 0 | 1 | 2 | 3 | 4;

export type IncidentHandlingMode =
  | 'Remote'
  | 'RemoteThenOnSite'
  | 'OnSiteRequired'
  | 'Unknown';

export type IncidentWorkflowStage =
  | 'Submitted'
  | 'Acknowledged'
  | 'RemoteTroubleshooting'
  | 'QueuedForSiteVisit'
  | 'OperatorEnRoute'
  | 'OperatorOnSite'
  | 'WaitingMaintenance'
  | 'EscalatedToAdmin'
  | 'Resolved'
  | 'Unknown';

export type LockerDispatchStatus =
  | 'Queued'
  | 'EnRoute'
  | 'OnSite'
  | 'Completed'
  | 'Cancelled'
  | 'Unknown';

export type IncidentPriority = 'Critical' | 'High' | 'Medium' | 'Low';

export type LockerDispatchSummaryDto = {
  id: string;
  status: LockerDispatchStatusDto | LockerDispatchStatus;
  operatorUserId: string | null;
  operatorName: string | null;
  estimatedMinutes: number | null;
  estimatedArrivalAt: string | null;
  departedAt: string | null;
  arrivedAt: string | null;
  affectedIncidentCount: number;
  version?: number;
};

export type LockerDispatchSummary = {
  id: string;
  status: LockerDispatchStatus;
  operatorUserId: string | null;
  operatorName: string | null;
  estimatedMinutes: number | null;
  estimatedArrivalAt: string | null;
  departedAt: string | null;
  arrivedAt: string | null;
  affectedIncidentCount: number;
  version: number;
};

export type IncidentPlaybookStepDto = {
  order: number;
  title: string;
  description: string;
};

export type IncidentPlaybookDto = {
  category: string;
  categoryLabel: string;
  handlingMode: IncidentHandlingModeDto | IncidentHandlingMode;
  summary: string;
  steps: IncidentPlaybookStepDto[];
};

export type IncidentPlaybook = {
  category: string;
  categoryLabel: string;
  handlingMode: IncidentHandlingMode;
  summary: string;
  steps: IncidentPlaybookStepDto[];
};

export type IncidentListItemDto = {
  id: string;
  type: string;
  source: IncidentSourceDto;
  status: IncidentStatusDto;
  title: string;
  lockerId: string;
  lockerCode: string;
  lockerAddress: string;
  parcelId: string | null;
  parcelCode: string | null;
  returnRequestId: string | null;
  returnCode: string | null;
  paymentTransactionId: string | null;
  assignedOperatorUserId: string | null;
  createdAt: string;
  updatedAt: string;
  referenceCode?: string;
  category?: string | null;
  priority?: string;
  handlingMode?: IncidentHandlingModeDto | IncidentHandlingMode;
  workflowStage?: IncidentWorkflowStageDto | IncidentWorkflowStage;
  requiresSiteVisit?: boolean;
  dueAt?: string | null;
  isOverdue?: boolean;
  assignedOperatorName?: string | null;
  activeDispatch?: LockerDispatchSummaryDto | null;
  reporterName?: string | null;
};

export type IncidentActionDto = {
  id: string;
  actionByUserId: string;
  actionByName: string;
  actionType: string;
  fromStatus: IncidentStatusDto | null;
  toStatus: IncidentStatusDto | null;
  notes: string | null;
  createdAt: string;
  isPublic?: boolean;
};

export type IncidentDetailDto = IncidentListItemDto & {
  description: string;
  evidenceUrl: string | null;
  reporterPhone?: string | null;
  lockerCompartmentId: string | null;
  lockerCompartmentCode: string | null;
  assignedOperatorName: string | null;
  resolutionSummary: string | null;
  escalatedAt: string | null;
  resolvedAt: string | null;
  actions: IncidentActionDto[];
  acknowledgedAt?: string | null;
  playbook?: IncidentPlaybookDto | null;
  reporterName?: string | null;
  linkedMaintenanceRequestId?: string | null;
  linkedMaintenanceStatus?: string | null;
  nextActionLabel?: string | null;
  allowedActions?: string[] | null;
  slaEscalationId?: string | null;
};

export type IncidentSummaryDto = {
  total: number;
  open: number;
  investigating: number;
  queuedForSiteVisit: number;
  enRoute: number;
  onSite: number;
  escalated: number;
  resolved: number;
  overdue: number;
  awaitingAcknowledgement?: number | null;
};

export type LockerDispatchIncidentItemDto = {
  id: string;
  referenceCode: string;
  type: string;
  category: string | null;
  priority: string;
  status: IncidentStatusDto | IncidentStatus;
  workflowStage: IncidentWorkflowStageDto | IncidentWorkflowStage;
  source: IncidentSourceDto | IncidentSource;
  title: string;
  compartmentCode: string | null;
  createdAt: string;
  dueAt: string | null;
  isOverdue: boolean;
};

export type LockerDispatchQueueItemDto = {
  id: string;
  lockerId: string;
  lockerCode: string;
  lockerAddress: string;
  lockerConnectionStatus: number | string;
  lockerOperationalStatus: number | string;
  status: LockerDispatchStatusDto | LockerDispatchStatus;
  operatorUserId: string | null;
  operatorName: string | null;
  estimatedMinutes: number | null;
  estimatedArrivalAt: string | null;
  departedAt: string | null;
  arrivedAt: string | null;
  completedAt: string | null;
  notes: string | null;
  highestPriority: string;
  earliestDueAt: string | null;
  isOverdue: boolean;
  openIncidentCount: number;
  affectedResidentCount: number;
  createdAt: string;
  updatedAt: string;
  incidents: LockerDispatchIncidentItemDto[];
  version?: number;
  assignedByUserId?: string | null;
  assignedAt?: string | null;
};

export type DispatchOperatorCandidateDto = {
  userId: string;
  fullName: string;
  phoneNumber: string | null;
  email: string | null;
};

/** `UpdateIncidentStatusRequest`. */
export type UpdateIncidentStatusRequestDto = {
  status: IncidentStatusDto;
  notes: string | null;
  resolutionSummary: string | null;
  expectedSlaEscalationId?: string;
};

/** `AddIncidentActionRequest`. */
export type AddIncidentActionRequestDto = { notes: string };

// ---------------------------------------------------------------------------
// View models
// ---------------------------------------------------------------------------

export type IncidentStatus =
  | 'Open'
  | 'Investigating'
  | 'Resolved'
  | 'Escalated'
  | 'Unknown';

export type IncidentSource =
  | 'Resident'
  | 'Shipper'
  | 'Guest'
  | 'System'
  | 'Unknown';

export type IncidentListItem = {
  id: string;
  type: string;
  source: IncidentSource;
  status: IncidentStatus;
  title: string;
  lockerId: string;
  lockerCode: string;
  lockerAddress: string;
  parcelCode: string | null;
  returnCode: string | null;
  createdAt: string;
  updatedAt: string;
  referenceCode: string;
  category: string | null;
  priority: IncidentPriority;
  handlingMode: IncidentHandlingMode;
  workflowStage: IncidentWorkflowStage;
  requiresSiteVisit: boolean;
  dueAt: string | null;
  isOverdue: boolean;
  assignedOperatorUserId: string | null;
  assignedOperatorName: string | null;
  activeDispatch: LockerDispatchSummary | null;
  reporterName: string | null;
};

export type IncidentAction = {
  id: string;
  actionByName: string;
  actionType: string;
  fromStatus: IncidentStatus | null;
  toStatus: IncidentStatus | null;
  notes: string | null;
  createdAt: string;
};

export type IncidentDetail = IncidentListItem & {
  description: string;
  lockerCompartmentId: string | null;
  evidenceUrl: string | null;
  reporterPhone: string | null;
  lockerCompartmentCode: string | null;
  assignedOperatorName: string | null;
  resolutionSummary: string | null;
  escalatedAt: string | null;
  resolvedAt: string | null;
  acknowledgedAt: string | null;
  actions: IncidentAction[];
  playbook: IncidentPlaybook | null;
  linkedMaintenanceRequestId: string | null;
  linkedMaintenanceStatus: string | null;
  nextActionLabel: string | null;
  allowedActions: string[] | null;
  slaEscalationId: string | null;
};

export type LockerDispatchIncidentItem = {
  id: string;
  referenceCode: string;
  type: string;
  category: string | null;
  priority: IncidentPriority;
  status: IncidentStatus;
  workflowStage: IncidentWorkflowStage;
  source: IncidentSource;
  title: string;
  compartmentCode: string | null;
  createdAt: string;
  dueAt: string | null;
  isOverdue: boolean;
};

export type LockerDispatchQueueItem = {
  id: string;
  lockerId: string;
  lockerCode: string;
  lockerAddress: string;
  isLockerOnline: boolean;
  isLockerOperational: boolean;
  status: LockerDispatchStatus;
  operatorUserId: string | null;
  operatorName: string | null;
  estimatedMinutes: number | null;
  estimatedArrivalAt: string | null;
  departedAt: string | null;
  arrivedAt: string | null;
  completedAt: string | null;
  notes: string | null;
  highestPriority: IncidentPriority;
  earliestDueAt: string | null;
  isOverdue: boolean;
  openIncidentCount: number;
  affectedResidentCount: number;
  createdAt: string;
  updatedAt: string;
  incidents: LockerDispatchIncidentItem[];
  version: number;
  assignedByUserId: string | null;
  assignedAt: string | null;
};

export type IncidentStatusFilter =
  | 'all'
  | 'Open'
  | 'Investigating'
  | 'Resolved'
  | 'Escalated';

/** Status an Operator can move an incident to. */
export type IncidentTransition = 'Investigating' | 'Resolved' | 'Escalated';
