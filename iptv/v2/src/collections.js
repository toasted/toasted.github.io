// Public directory addresses only. Rendering this catalogue makes no requests.
const free = 'https://raw.githubusercontent.com/Free-TV/IPTV/master/';
const kodi = 'https://raw.githubusercontent.com/jnk22/kodinerds-iptv/master/iptv/clean/';

export const collections = [
  {
    key: 'free-ca',
    provider: 'Free-TV',
    title: 'Canada',
    label: 'Free-TV Canada',
    symbol: '🇨🇦',
    description: 'English and French channels',
    url: free + 'playlists/playlist_canada.m3u8',
  },
  {
    key: 'free-us',
    provider: 'Free-TV',
    title: 'USA',
    label: 'Free-TV USA',
    symbol: '🇺🇸',
    description: 'News and entertainment',
    url: free + 'playlists/playlist_usa.m3u8',
  },
  {
    key: 'free-uk',
    provider: 'Free-TV',
    title: 'United Kingdom',
    label: 'Free-TV UK',
    symbol: '🇬🇧',
    description: 'British television',
    url: free + 'playlists/playlist_uk.m3u8',
  },
  {
    key: 'free-world',
    provider: 'Free-TV',
    title: 'Worldwide',
    label: 'Free-TV Worldwide',
    description: 'Includes the regional lists above',
    url: free + 'playlist.m3u8',
  },
  {
    key: 'kodi-tv',
    provider: 'Kodinerds',
    title: 'International',
    label: 'Kodinerds International',
    description: 'German and international TV',
    url: kodi + 'clean_tv.m3u',
  },
  {
    key: 'kodi-en',
    provider: 'Kodinerds',
    title: 'USA & UK',
    label: 'Kodinerds USA & UK',
    description: 'English-language selection',
    url: kodi + 'clean_tv_usuk.m3u',
  },
  {
    key: 'tdt',
    provider: 'TDTChannels',
    title: 'Spain & beyond',
    label: 'TDTChannels TV',
    symbol: '🇪🇸',
    description: 'Download and import a file',
    file: 'https://www.tdtchannels.com/lists/tv.m3u8',
  },
];

export function byAddress(url) {
  return url && collections.find((entry) => entry.url === url);
}

// Recognize an existing manual import by its exact public URL, even after a rename.
// For a file, use only the explicit library association, never its filename or label.
export function installed(items, entry) {
  return items.find((item) =>
    entry.file ? item.collection === entry.key && !item.url : item.url === entry.url,
  );
}
