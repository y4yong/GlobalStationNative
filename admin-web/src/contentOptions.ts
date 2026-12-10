import {
  CONTENT_CATEGORIES,
  CONTENT_GENRES,
  CONTENT_RATINGS,
  CONTENT_RATING_LABELS,
} from '../../src/data/contentOptions';

export const contentGenres = CONTENT_GENRES;
export const contentCategories = CONTENT_CATEGORIES;
export const contentRatings = CONTENT_RATINGS;
export const contentRatingLabels = CONTENT_RATING_LABELS;

type Genre = (typeof contentGenres)[number];
type Category = (typeof contentCategories)[number];

const genreGroups: Array<{ label: string; values: readonly Genre[] }> = [
  { label: 'Action & adventure', values: ['Action', 'Adventure', 'Martial Arts', 'War', 'Western'] },
  { label: 'Comedy, family & animation', values: ['Animation', 'Comedy', 'Family', 'Kids', 'Romantic Comedy'] },
  { label: 'Drama & relationships', values: ['Coming of Age', 'Drama', 'Melodrama', 'Romance', 'Slice of Life', 'Teen', 'Youth'] },
  { label: 'Crime, mystery & suspense', values: ['Crime', 'Legal', 'Mystery', 'Psychological', 'Thriller'] },
  { label: 'Fantasy & speculative', values: ['Fantasy', 'Horror', 'Paranormal', 'Science Fiction', 'Supernatural'] },
  { label: 'Factual & real life', values: ['Biography', 'Documentary', 'History', 'Medical', 'Political', 'Sports'] },
  { label: 'Music', values: ['Musical'] },
];

const categoryGroups: Array<{ label: string; values: readonly Category[] }> = [
  { label: 'Drama & series', values: ['AI Drama', 'Malay Drama', 'Original Series', 'Korean Drama', 'Chinese Drama', 'Tamil Drama', 'Indonesian Drama', 'Japanese Drama', 'Thai Drama', 'Short Drama', 'Local Drama'] },
  { label: 'Films & animation', values: ['Film', 'Short Film', 'Animation'] },
  { label: 'Music & performance', values: ['Music Video', 'Local Music Video', 'Concert'] },
  { label: 'Factual, lifestyle & entertainment', values: ['Documentary', 'Reality Show', 'Talk Show', 'Lifestyle', 'Travel & Food', 'Sports', 'Education', 'Behind the Scenes', 'Variety'] },
  { label: 'Family', values: ['Kids & Family'] },
];

function addUngrouped<T extends string>(
  groups: Array<{ label: string; values: readonly T[] }>,
  allValues: readonly T[],
  label: string,
) {
  const grouped = new Set(groups.flatMap(group => group.values));
  const ungrouped = allValues.filter(value => !grouped.has(value));
  return ungrouped.length ? [...groups, { label, values: ungrouped }] : groups;
}

export const contentGenreGroups = addUngrouped(genreGroups, contentGenres, 'Other genres');
export const contentCategoryGroups = addUngrouped(categoryGroups, contentCategories, 'Other categories');
