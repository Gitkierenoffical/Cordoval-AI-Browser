export function chooseSpeechFormat(formats: string[] | undefined): string {
  const list = formats && formats.length ? formats : ['mp3'];
  if (list.includes('mp3')) return 'mp3';
  if (list.includes('wav')) return 'wav';
  if (list.includes('pcm')) return 'pcm';
  return list[0];
}

export function speechMime(format: string): string {
  if (format === 'wav' || format === 'pcm') return 'audio/wav';
  if (format === 'opus') return 'audio/ogg';
  if (format === 'flac') return 'audio/flac';
  if (format === 'aac') return 'audio/aac';
  return 'audio/mpeg';
}
