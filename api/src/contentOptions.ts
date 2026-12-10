import { z } from 'zod';

export const SHORT_EPISODE_MIN_SECONDS = 30;
export const SHORT_EPISODE_MAX_SECONDS = 60;

export const contentGenres = [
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

const genreListSchema = z.array(z.enum(contentGenres))
  .min(1, 'Choose at least one genre.')
  .max(contentGenres.length)
  .refine((genres) => new Set(genres).size === genres.length, 'Choose each genre only once.')
  .transform((genres) => genres.join(', '));

export const contentGenreSchema = z.preprocess((value) => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') return value.split(',').map((genre) => genre.trim()).filter(Boolean);
  return value;
}, genreListSchema);

export const contentCategories = [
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

export const contentRatings = ['U', 'P12', '13', '16', '18'] as const;
export type ContentRating = (typeof contentRatings)[number];

export const mediaTrackLanguages = [
  'Malay',
  'English',
  'Mandarin',
  'Tamil',
  'Indonesian',
  'Japanese',
  'Korean',
  'Thai',
] as const;
