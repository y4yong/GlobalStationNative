export function isValidEpisodeDuration(seconds: number): boolean {
  return Number.isSafeInteger(seconds) && seconds > 0;
}

export function formatEpisodeDuration(seconds: number): string {
  if (!isValidEpisodeDuration(seconds)) return 'Duration unavailable';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  if (hours) return remainingSeconds ? `${hours} hr ${minutes} min ${remainingSeconds} sec` : `${hours} hr ${minutes} min`;
  if (minutes) return remainingSeconds ? `${minutes} min ${remainingSeconds} sec` : `${minutes} min`;
  return `${remainingSeconds} sec`;
}
