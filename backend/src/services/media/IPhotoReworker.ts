export interface PhotoTags {
  category?: string;
  subCategory?: string;
  color?: string;
  fabric?: string;
  season?: string;
}

export interface ReworkResult {
  flatLayBuffer: Buffer;
  flatLayContentType: string;
  flatLayExtension: string;
  thumbnailBuffer: Buffer;
  thumbnailContentType: string;
  thumbnailExtension: string;
  tags: PhotoTags;
  source: 'gemini' | 'studio-fallback';
  fallbackReason?: string;
}

export interface IPhotoReworker {
  rework(input: Buffer, contentType: string): Promise<ReworkResult>;
}
