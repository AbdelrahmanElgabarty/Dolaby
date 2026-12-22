export type PhotoJobStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface PhotoJob {
  id: number;
  itemId: number;
  userId: number;
  originalKey: string;
  status: PhotoJobStatus;
  attempts: number;
  lastError?: string;
  nextAttemptAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewPhotoJob {
  itemId: number;
  userId: number;
  originalKey: string;
  nextAttemptAt?: Date;
}
