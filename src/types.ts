export type MediaType = 'image' | 'video';

export interface MediaItem {
  id: string;
  originalName: string;
  mimeType: string;
  mediaType: MediaType;
  size: number;
  createdAt: string;
  views: number;
}

export interface ConversionStats {
  totalPeople: number;
  totalLinks: number;
  totalImages: number;
  totalVideos: number;
  totalViews: number;
}

export interface LinksResponse {
  items: MediaItem[];
  stats: ConversionStats;
}

export interface UploadResponse {
  item: MediaItem;
  stats: ConversionStats;
}
