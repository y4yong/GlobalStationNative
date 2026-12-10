import type { ContentRating } from '../contentOptions';

export type UserRole = 'VIEWER' | 'CREATOR' | 'ADVERTISER' | 'ADMIN';

export interface Episode {
  id: string;
  title: string;
  contentType: 'MOVIE' | 'SERIES';
  duration: string;
  rating: ContentRating;
  requiresVip: boolean;
  canBuyWithCoins?: boolean;
  coinPrice?: number;
  subtitleLanguages?: string[];
  dubbingLanguages?: string[];
}

export interface DramaItem {
  id: string;
  title: string;
  category: string;
  genre: string;
  rating: ContentRating;
  badge: 'VIP' | 'FREE';
  posterUrl?: string;
  posterHorizontalUrl?: string;
  creatorName?: string;
  contentType: 'MOVIE' | 'SERIES';
  createdAt: string;
  trendingViews: number;
  progress?: number;
  timeLeft?: string;
  tag?: string;
  description: string;
  episodes: Episode[];
}
