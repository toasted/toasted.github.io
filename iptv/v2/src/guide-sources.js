// Exact IPTV-org editions paired with the provider's channel ID and display name.
// A renamed or recycled numeric ID must be reviewed before it can match again.
const canada = {
  470320: ['CBCTelevision.ca@CBMTDT', 'CBMT - CBC Montreal'],
  470321: ['CBCTelevision.ca@CBNTDT', 'CBC St. John’s'],
  470346: ['IciRDI.ca@SD', 'ICI RDI HD'],
  470371: ['TheWeatherNetwork.ca@SD', 'The Weather Network Canada HD'],
  470384: ['CBCTelevision.ca@CBUTDT', 'CBC Vancouver HD'],
  470410: ['CBCTelevision.ca@CBHTDT', 'CBC Halifax'],
  470436: ['CBCTelevision.ca@CBETDT', 'CBC Television-Windsor 9'],
  470466: ['KnowledgeNetwork.ca@SD', 'Knowledge Network'],
  470475: ['TSC.ca@SD', 'TSC'],
  470498: ['CBCTelevision.ca@CBOTDT', 'CBC Ottawa'],
  470533: ['CBCTelevision.ca@CBKTDT', 'CBC Saskatchewan'],
  470605: ['NTV.ca@CJONDT', 'NTV'],
  470621: ['CP24.ca@SD', 'Cable Pulse 24 (CP24) HD'],
  470695: ['CBCNewsNetwork.ca@SD', 'CBC News Network'],
  470699: ['FightNetwork.ca@SD', 'The Fight Network'],
  470700: ['CBCTelevision.ca@CBRTDT', 'CBC Calgary HD'],
  470710: ['WildTV.ca@SD', 'WILD TV'],
  470762: ['CBCTelevision.ca@CBCTDT', 'CBCT'],
  470787: ['BNNBloomberg.ca@SD', 'BNN Bloomberg'],
  470788: ['CBCTelevision.ca@CBXTDT', 'CBC Edmonton HD'],
  470797: ['LoveNature.ca@SD', 'Love Nature'],
  470853: ['CBCTelevision.ca@CBLTDT', 'CBC Toronto HD'],
  470854: ['CBCTelevision.ca@CBWTDT', 'CBC Winnipeg'],
  470884: ['Savoirmedia.ca@CFTUDT', 'Savoir média'],
  470901: ['CPACEnglish.ca@SD', '[CPAC] Cable Public Affairs Channel HD'],
};
const britain = {
  9176: ['Blaze.uk@SD', 'BLAZE'],
  9186: ['QVC.uk@SD', 'QVC HD'],
  9291: ['QVCExtra.uk@SD', 'QVC Extra'],
  9467: ['S4C.uk@SD', 'S4C HD'],
  9527: ['QVCStyle.uk@SD', 'QVC Style HD'],
  9617: ['QVCBeauty.uk@SD', 'QVC Beauty'],
  12059: ['BBCAlba.uk@SD', 'BBC ALBA HD'],
  12060: ['BBCParliament.uk@SD', 'BBC Parliament HD'],
  12108: ['BBCTwo.uk@NorthernIrelandHD', 'BBC Two NI HD'],
  12113: ['Channel4.uk@UK', 'Channel 4 HD'],
  12133: ['GBNews.uk@SD', 'GB News HD'],
  12143: ['GREATmovies.uk@UK', 'GREAT! movies'],
  12150: ['CBeebies.uk@SD', 'CBeebies HD'],
  12158: ['BBCThree.uk@SD', 'BBC Three HD'],
  12159: ['BBCOne.uk@NorthernIrelandHD', 'BBC One NI HD'],
  12162: ['BBCNews.uk@UKHD', 'BBC NEWS HD'],
  12249: ['BBCOne.uk@South', 'BBC One Sth HD'],
  12250: ['BBCOne.uk@YorkshireHD', 'BBC One Yorks HD'],
  12251: ['BBCOne.uk@SouthWest', 'BBC One S West HD'],
  12252: ['BBCTwo.uk@Wales', 'BBC Two Wal HD'],
  12294: ['BBCOne.uk@ScotlandHD', 'BBC One ScotHD'],
  12299: ['BBCOne.uk@Wales', 'BBC One Wal HD'],
  12300: ['BBCFour.uk@UK', 'BBC Four HD'],
  12379: ['BBCOne.uk@EastMidlandsHD', 'BBC One E Mid HD'],
  12381: ['BBCOne.uk@NorthWestHD', 'BBC One N West HD'],
  12382: ['BBCOne.uk@East', 'BBC One EastHD'],
  12383: ['BBCOne.uk@West', 'BBC One West HD'],
  12385: ['BBCOne.uk@London', 'BBC One Lon HD'],
  12386: ['BBCOne.uk@WestMidlands', 'BBC One WM HD'],
  12387: ['BBCOne.uk@NorthEastCumbriaHD', 'BBC One NE&C HD'],
  12388: ['BBCOne.uk@SouthEast', 'BBC One S East HD'],
  12497: ['CBBC.uk@SD', 'CBBC HD'],
  12499: ['BBCTwo.uk@HD', 'BBC Two HD'],
  486749: ['TrueCrime.uk@SD', 'True Crime'],
};
const pluto = (country, code) => ({
  name: 'Pluto TV ' + country,
  url: 'https://i.mjh.nz/PlutoTV/' + code + '.xml.gz',
  match: (id) => (/^[a-f0-9]{24}$/.test(id) ? 'pluto:' + id : null),
});
function broadcast(name, code, ids) {
  return {
    name,
    url: 'https://epg.pw/xmltv/epg_' + code + '.xml.gz',
    accepts: (id) => Object.hasOwn(ids, id),
    match: (id, label) => (Object.hasOwn(ids, id) && ids[id][1] === label ? ids[id][0] : null),
  };
}
const pbs = {
  name: 'PBS USA',
  url: 'https://i.mjh.nz/PBS/all.xml.gz',
  match: (id) =>
    /^[A-Z]{4}$/.test(id) ? 'PBS.us@' + id + (['KMOS', 'KUON'].includes(id) ? 'TV' : '') : null,
};

export const regions = [
  {
    id: 'CA',
    name: 'Canada',
    flag: '🇨🇦',
    detail: 'CBC, CP24, Pluto TV and more',
    feeds: [broadcast('EPG.pw Canada', 'CA', canada), pluto('Canada', 'ca')],
  },
  {
    id: 'US',
    name: 'USA',
    flag: '🇺🇸',
    detail: 'Local PBS stations and Pluto TV',
    feeds: [pbs, pluto('USA', 'us')],
  },
  {
    id: 'UK',
    name: 'United Kingdom',
    flag: '🇬🇧',
    detail: 'BBC, Channel 4, Pluto TV and more',
    feeds: [broadcast('EPG.pw UK', 'GB', britain), pluto('UK', 'gb')],
  },
];
export function validRegions(ids) {
  return (
    Array.isArray(ids) &&
    ids.length > 0 &&
    ids.length <= regions.length &&
    new Set(ids).size === ids.length &&
    ids.every((id) => regions.some((r) => r.id === id))
  );
}
export const regionNames = (ids) =>
  regions
    .filter((r) => ids.includes(r.id))
    .map((r) => r.name)
    .join(' · ');

// Never infer an edition from a partial name, a logo or an unrelated URL.
export function plutoKey(station) {
  let key;
  for (const variant of station.variants || []) {
    const id = /^https:\/\/jmp2\.uk\/plu-([a-f0-9]{24})\.m3u8(?:[?#]|$)/.exec(variant.url)?.[1];
    if (!id) continue;
    if (key && key !== 'pluto:' + id) return;
    key = 'pluto:' + id;
  }
  return key;
}

export function addFeed(result, feed, data) {
  const initial = result.schedules.size;
  for (const [id, rows] of data.schedules) {
    const label = data.channels.get(id);
    const key = feed.match(id, label);
    if (!key || result.schedules.has(key)) continue;
    result.channels.set(key, label);
    result.schedules.set(key, rows);
    result.providers.set(key, feed.name);
  }
  if (result.schedules.size === initial) return false;
  result.skipped += data.skipped;
  result.overlaps += data.overlaps;
  return true;
}

// Preserve unexpired entries from a temporarily unavailable feed on refresh.
export function keepAvailable(result, prior, failed) {
  if (!failed?.length || !prior?.providers) return;
  for (const [key, rows] of prior.schedules) {
    const name = prior.providers.get(key);
    if (!failed.includes(name) || result.schedules.has(key)) continue;
    result.channels.set(key, prior.channels.get(key));
    result.schedules.set(key, rows);
    result.providers.set(key, name);
  }
}
