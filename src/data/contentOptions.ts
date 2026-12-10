export const CONTENT_GENRES = [
  'Action',
  'Adventure',
  'Animation',
  'Biography',
  'Comedy',
  'Coming of Age',
  'Crime',
  'Documentary',
  'Drama',
  'Family',
  'Fantasy',
  'History',
  'Horror',
  'Kids',
  'Legal',
  'Medical',
  'Martial Arts',
  'Melodrama',
  'Mystery',
  'Musical',
  'Paranormal',
  'Political',
  'Psychological',
  'Romance',
  'Romantic Comedy',
  'Science Fiction',
  'Slice of Life',
  'Sports',
  'Supernatural',
  'Teen',
  'Thriller',
  'War',
  'Western',
  'Youth',
] as const;

export const CONTENT_CATEGORIES = [
  'Documentary',
  'Film',
  'AI Drama',
  'Music Video',
  'Malay Drama',
  'Original Series',
  'Korean Drama',
  'Chinese Drama',
  'Tamil Drama',
  'Indonesian Drama',
  'Japanese Drama',
  'Thai Drama',
  'Short Drama',
  'Short Film',
  'Local Drama',
  'Local Music Video',
  'Animation',
  'Reality Show',
  'Talk Show',
  'Concert',
  'Lifestyle',
  'Travel & Food',
  'Sports',
  'Kids & Family',
  'Education',
  'Behind the Scenes',
  'Variety',
] as const;

export const CONTENT_RATINGS = ['U', 'P12', '13', '16', '18'] as const;
export type ContentRating = (typeof CONTENT_RATINGS)[number];

export const CONTENT_RATING_LABELS: Record<ContentRating, string> = {
  U: 'U - All ages',
  P12: 'P12 - Parental guidance under 12',
  '13': '13 - Ages 13+',
  '16': '16 - Ages 16+',
  '18': '18 - Ages 18+',
};

export function normalizeContentRating(value: string): ContentRating {
  const normalized = value === 'P13' ? 'P12' : value;
  return CONTENT_RATINGS.includes(normalized as ContentRating) ? normalized as ContentRating : 'P12';
}
