import { describe, expect, it } from 'vitest';
import {
  dedupeHistory,
  historyDisplay,
  isBareUrlTitle,
  isConsecutiveHistoryDuplicate,
  prependHistory,
} from '../../src/shared/logic/history';

describe('history display', () => {
  it('treats a title that is just the URL, with or without the scheme, as no title', () => {
    expect(isBareUrlTitle('httpbin.org/post', 'https://httpbin.org/post')).toBe(true);
    expect(isBareUrlTitle('https://httpbin.org/post', 'https://httpbin.org/post')).toBe(true);
    expect(isBareUrlTitle('Post a request', 'https://httpbin.org/post')).toBe(false);
    expect(historyDisplay({ title: 'httpbin.org/post', url: 'https://httpbin.org/post' })).toEqual({
      title: 'httpbin.org/post',
      url: 'https://httpbin.org/post',
      showUrl: true,
    });
    expect(historyDisplay({ title: 'httpbin.org/forms/post', url: 'https://httpbin.org/forms/post' })).toEqual({
      title: 'httpbin.org/forms/post',
      url: 'https://httpbin.org/forms/post',
      showUrl: true,
    });
    expect(historyDisplay({ title: 'https://httpbin.org/forms/post', url: 'https://httpbin.org/forms/post' })).toEqual({
      title: 'httpbin.org/forms/post',
      url: 'https://httpbin.org/forms/post',
      showUrl: true,
    });
  });

  it('keeps a real page title', () => {
    expect(historyDisplay({ title: 'Manchester - BBC Weather', url: 'https://www.bbc.co.uk/weather/2643123' })).toEqual({
      title: 'Manchester - BBC Weather',
      url: 'https://www.bbc.co.uk/weather/2643123',
      showUrl: true,
    });
  });
});

describe('history dedupe', () => {
  it('treats bbc.com and bbc.co.uk consecutive entries as the same site', () => {
    const weather = [
      { title: 'Manchester - BBC Weather', url: 'https://www.bbc.co.uk/weather/2643123' },
      { title: 'Manchester - BBC Weather', url: 'https://www.bbc.com/weather/2643123' },
    ];
    expect(isConsecutiveHistoryDuplicate(weather[0], weather[1])).toBe(true);
    const afterWeather = prependHistory([weather[0]], weather[1]);
    expect(afterWeather).toHaveLength(1);
    expect(afterWeather[0].url).toBe('https://www.bbc.com/weather/2643123');
    const home = [
      { title: 'BBC Weather', url: 'https://www.bbc.co.uk/weather' },
      { title: 'BBC Weather', url: 'https://www.bbc.com/weather' },
    ];
    expect(isConsecutiveHistoryDuplicate(home[0], home[1])).toBe(true);
  });

  it('dedupes consecutive entries with the same title and path', () => {
    const first = { title: 'Example page', url: 'https://one.example/a/b' };
    const second = { title: 'Example page', url: 'https://two.example/a/b' };
    expect(isConsecutiveHistoryDuplicate(first, second)).toBe(true);
    expect(dedupeHistory([first, second])).toEqual([first]);
  });

  it('keeps non-consecutive visits and removes only consecutive duplicates', () => {
    const a = { title: 'A', url: 'https://example.com/a' };
    const b = { title: 'B', url: 'https://example.com/b' };
    expect(prependHistory([b, a], a)).toEqual([a, b, a]);
    expect(dedupeHistory([a, a, b, b, a])).toEqual([a, b, a]);
  });
});
