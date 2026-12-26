export type UserRole = 'ADMIN' | 'OFICIAL' | 'EFECTIVO';

export type EmergencyType =
  | 'INCENDIO_ESTRUCTURAL'
  | 'INCENDIO_VEHICULAR'
  | 'RESCATE'
  | 'FUGA_GAS'
  | 'EMERGENCIA_MEDICA';

export type AlertStatus = 'ACTIVE' | 'CONTROLLED' | 'FINISHED';
export type AcknowledgementStatus = 'GOING_TO_STATION' | 'GOING_TO_SCENE' | 'UNAVAILABLE';

export interface SessionUser {
  id: string;
  fullName: string;
  rank: string;
  phone: string;
  role: UserRole;
  deviceLinked: boolean;
}

export interface AlertLocation {
  latitude: number;
  longitude: number;
}

export interface AlertAcknowledgement {
  userId: string;
  fullName: string;
  rank: string;
  status: AcknowledgementStatus;
  updatedAt: string;
}

export interface EmergencyAlert {
  id: string;
  type: EmergencyType;
  reference: string;
  note: string | null;
  location: AlertLocation;
  status: AlertStatus;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  closedAt: string | null;
  acknowledgements: AlertAcknowledgement[];
}

export interface CreateAlertInput {
  clientId?: string;
  type: EmergencyType;
  reference: string;
  note?: string;
  location: AlertLocation;
}

export interface AcknowledgeInput {
  status: AcknowledgementStatus;
}

export interface CloseAlertInput {
  status: Exclude<AlertStatus, 'ACTIVE'>;
}

export interface UserRecord extends SessionUser {
  active: boolean;
  createdAt: string;
}

export interface CreateUserInput {
  fullName: string;
  rank: string;
  phone: string;
  role: 'OFICIAL' | 'EFECTIVO';
}

export interface AuthSession {
  token: string;
  user: SessionUser;
}

export interface ServerToClientEvents {
  'alert:new': (alert: EmergencyAlert) => void;
  'alert:updated': (alert: EmergencyAlert) => void;
  'alert:closed': (alert: EmergencyAlert) => void;
}

export interface ClientToServerEvents {
  'alerts:subscribe': () => void;
}
