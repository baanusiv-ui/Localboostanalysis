// Read-only reviewed snapshots. No scraping, inference from impressions or external requests.
const check = ok => { if (!ok) throw Error('Invalid local observation'); };
const label = s => typeof s === 'string' && s.length <= 100 && s.trim() === s && /^[\p{L}\p{M}\p{N} &'().-]+$/u.test(s);
const timestamp = (s, now) => {
  check(typeof s === 'string' && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s && Date.parse(s) <= now);
  return Date.parse(s);
};
export function localSummary(doc, now = Date.now()) {
  check(doc?.schemaVersion === 1 && doc.source === 'reviewed_manual_observation' &&
    doc.organizationId === 'paanagam' && doc.outletId === 'branch_valayapatty' &&
    Array.isArray(doc.rows) && doc.rows.length <= 250);
  const reviewed = timestamp(doc.reviewedAt, now);
  const series = new Map(), links = new Map();
  for (const row of doc.rows) {
    const evidenceRef=row.evidenceRef??null;
    if(evidenceRef!==null)check(typeof evidenceRef==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(evidenceRef));
    const time = timestamp(row.observedAt, reviewed);
    if (row.kind === 'backlink') {
      const url = new URL(row.sourcePage);
      check(url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        !url.search && !url.hash && url.href === row.sourcePage && url.href.length <= 500 &&
        /^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname) && !/(^|\.)96degree\.co\.in$/.test(url.hostname) &&
        ['Namakkal','Valayapatty'].includes(row.area) && typeof row.present === 'boolean' &&
        ['https://96degree.co.in/','https://96degree.co.in/valayapatty-cafe','https://96degree.co.in/ta','https://96degree.co.in/en'].includes(row.target));
      const linkType=row.linkType??null,relevance=row.relevance??null;
      check([null,'editorial','directory','sponsored','ugc','nofollow'].includes(linkType));
      check([null,'local','industry','both','unrelated'].includes(relevance));
      const key = JSON.stringify([row.sourcePage,row.target]);
      const history = links.get(key) ?? new Map();
      check(!history.has(time));
      history.set(time,{sourcePage:row.sourcePage,linkType,relevance,evidenceRef,host:url.hostname.replace(/^www\./,''),area:row.area,target:row.target,present:row.present,observedAt:row.observedAt});
      links.set(key,history);
      continue;
    }
    check(row.kind === 'google_maps' && label(row.query) && label(row.competitor) &&
      Number.isInteger(row.latE5) && Math.abs(row.latE5)<=9000000 &&
      Number.isInteger(row.lngE5) && Math.abs(row.lngE5)<=18000000 &&
      ['en','ta','hi'].includes(row.language) && ['mobile','desktop'].includes(row.device) &&
      Number.isInteger(row.depth) && row.depth>=1 && row.depth<=100);
    for (const rank of [row.rank,row.competitorRank]) check(rank === null || (Number.isInteger(rank) && rank>=1 && rank<=row.depth));
    check(row.rank === null || row.rank !== row.competitorRank);
    const {query,competitor,latE5,lngE5,language,device,depth,rank,competitorRank,observedAt} = row;
    const identified=row.locationId!==undefined||row.competitorPlaceId!==undefined;
    if(identified)check(row.locationId==='locations/10795263805288867929'&&evidenceRef!==null&&
      typeof row.competitorPlaceId==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(row.competitorPlaceId));
    const context = {locationId:row.locationId??null,competitorPlaceId:row.competitorPlaceId??null,query,competitor,latE5,lngE5,language,device,depth};
    const key = JSON.stringify(context), history = series.get(key) ?? new Map();
    check(!history.has(time));
    history.set(time,{...context,evidenceRef,rank,competitorRank,observedAt});
    series.set(key,history);
  }
  const newest = history => [...history.values()].sort((a,b)=>b.observedAt.localeCompare(a.observedAt));
  const maps = [...series.values()].map(history=>{
    const [last,prior] = newest(history);
    return {...last,rankGap:last.rank!==null&&last.competitorRank!==null?last.rank-last.competitorRank:null,
      competitorImprovement:prior?.competitorRank!=null&&last.competitorRank!==null?prior.competitorRank-last.competitorRank:null,
      priorAt:prior?.observedAt??null,improvement:prior?.rank!=null && last.rank!==null ? prior.rank-last.rank:null};
  });
  const backlinks = [...links.values()].map(h=>{
    const [last,prior]=newest(h);
    return {...last,change:!prior?'First observation':last.present===prior.present?'Unchanged':last.present?'Newly observed':'Lost'};
  });
  return {reviewedAt:doc.reviewedAt,maps,backlinks,referringHosts:new Set(backlinks.filter(b=>b.present).map(b=>b.host)).size};
}
