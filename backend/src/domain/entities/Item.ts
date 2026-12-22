import { ItemStatus } from '../enums/ItemStatus';

export type PhotoStatus = 'none' | 'processing' | 'ready' | 'failed';

export interface Item {
  id: number;
  userId: number;
  name: string;
  category: string;
  subCategory?: string;
  color: string;
  season: string;
  fabric: string;
  brand?: string;
  size?: string;
  purchasePrice?: number;
  purchaseDate?: string;
  condition?: string;
  notes?: string;
  isArchived?: boolean;
  originalPhotoUrl?: string;
  photoUrl?: string;
  thumbnailUrl?: string;
  photoStatus?: PhotoStatus;
  photoError?: string;
  status: ItemStatus;
  createdAt: Date;
}

export type NewItem = Omit<Item, 'id' | 'status' | 'createdAt'>;
