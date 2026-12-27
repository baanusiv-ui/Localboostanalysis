// Pure projections from approved outlet aggregates. No DB writes or provider calls.
export function check(value){if(!value)throw Error('Invalid approved evidence');}
export const ref=s=>typeof s==='string'&&/^[A-Za-z0-9_.-]{1,80}$/.test(s);
export const count=n=>Number.isSafeInteger(n)&&n>=0;
export const day=s=>typeof s==='string'&&/^20\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export const dateIST=ms=>new Date(ms+19800000).toISOString().slice(0,10);
export function unique(rows,key='id',limit=100){
 check(Array.isArray(rows)&&rows.length<=limit&&rows.every(r=>ref(r?.[key]))&&new Set(rows.map(r=>r[key])).size===rows.length);
 return rows;
}
const money=n=>{check(Number.isSafeInteger(n));return '₹'+(n/100).toFixed(2);};
const pct=(n,total)=>total?(100*n/total).toFixed(1)+'%':'Undefined';
const sum=values=>values.reduce((n,v)=>{check(Number.isSafeInteger(n+v));return n+v;},0);
function period(d,asOf){
 check(day(d.start)&&day(d.end)&&d.start<=d.end&&d.end<=asOf);
 return d.start+' – '+d.end+' IST';
}
export function finance(d,asOf){
 const range=period(d,asOf);
 check(d.end<asOf&&d.closed===true&&d.currency==='INR'&&d.refundsApplied===true&&count(d.netRevenuePaise));
 const expenses=unique(d.expenses).map(r=>{check(Number.isSafeInteger(r.signedPaise));return r.signedPaise;});
 const cost=d.fifoComplete===true;
 check(cost?count(d.cogsPaise):d.cogsPaise===null);
 const gross=cost?d.netRevenuePaise-d.cogsPaise:null;
 const expense=sum(expenses);
 const net=gross!==null&&d.expensesComplete===true?sum([gross,-expense]):null;
 return [range,'Post-refund revenue '+money(d.netRevenuePaise),
  gross===null?'Gross profit withheld · incomplete FIFO':'Gross profit '+money(gross)+' · margin '+pct(gross,d.netRevenuePaise),
  d.expensesComplete===true?'Signed expenses '+money(expense):'Incomplete expense coverage',
  net===null?'Net profit unavailable':'Net profit '+money(net)];
}
export function targets(d,asOf){
 return unique(d.rows).map(r=>{
  check(['revenuePaise','transactions','loyaltyMembers','sessions'].includes(r.metric)&&
   count(r.baseline)&&count(r.actual)&&count(r.target)&&r.target>r.baseline&&ref(r.approvalRef));
  check(day(r.start)&&day(r.end)&&r.start<=asOf&&r.start<=r.end&&r.coveredThrough===(r.end<asOf?r.end:asOf));
  const show=v=>r.metric==='revenuePaise'?money(v):String(v);
  return r.metric+' · '+r.start+' – '+r.end+' · baseline '+show(r.baseline)+' · '+show(r.actual)+' of '+show(r.target)+' · change achieved '+pct(r.actual-r.baseline,r.target-r.baseline);
 });
}
export function forecast(d,asOf){
 const rows=unique(d.days,'date',90);
 check(d.authoritative===true&&rows.length>=35);
 rows.forEach((r,i)=>check(day(r.date)&&Date.parse(r.date)===Date.parse(asOf)-(rows.length-i)*86400000&&r.closed===true&&count(r.netRevenuePaise)));
 const weeks=rows.slice(-35).map(r=>r.netRevenuePaise);
 const means=offset=>Array.from({length:7},(_,i)=>Math.round(sum([0,1,2,3].map(j=>weeks[offset+i+7*j]))/4));
 const predicted=means(0),next=means(7);
 const error=Math.round(sum(predicted.map((v,i)=>Math.abs(v-weeks[i+28])))/7);
 return ['Seven days from '+asOf+' · mean of four matching weekdays. Assumes unchanged trading conditions.',
  'Revenue estimate '+money(sum(next)),'Previous seven-day holdout · mean absolute daily error '+money(error)];
}
export function acquisition(d,asOf){
 const range=period(d,asOf);
 check(ref(d.campaign)&&d.model==='last_non_direct_click'&&d.deduplicated===true&&d.posMatched===true&&
  [d.spendPaise,d.sessions,d.convertingSessions,d.newCustomers,d.netRevenuePaise].every(count)&&
  d.convertingSessions<=d.sessions&&d.newCustomers<=d.convertingSessions);
 return [range+' · '+d.campaign+' · last non-direct click',
  'Session conversion '+pct(d.convertingSessions,d.sessions)+' · '+d.convertingSessions+' of '+d.sessions,
  'New customers '+d.newCustomers+' · CAC '+(d.newCustomers?money(Math.round(d.spendPaise/d.newCustomers)):'Undefined'),
  'Attributed post-refund revenue '+money(d.netRevenuePaise)+' · spend '+money(d.spendPaise)+' · ROAS '+(d.spendPaise?(d.netRevenuePaise/d.spendPaise).toFixed(2)+'×':'Undefined')];
}
export function cohorts(d,asOf){
 const range=period(d,asOf);
 check(d.uniqueCustomers===true&&[d.firstTime,d.returning,d.frequent,d.optedIn].every(count));
 const total=sum([d.firstTime,d.returning]);
 check(d.frequent<=d.returning&&d.optedIn<=total&&d.frequentThreshold>=2&&count(d.frequentThreshold));
 return [range,'First-time '+d.firstTime+' · returning '+d.returning+' of '+total+' ('+pct(d.returning,total)+')',
  'At least '+d.frequentThreshold+' visits among returning customers · '+d.frequent,'Opted in '+d.optedIn+' · no contact list exposed'];
}
export function contribution(d,asOf){
 const range=period(d,asOf);
 check(d.refundsAttributed===true&&d.costCoverage==='complete');
 return unique(d.items).map(r=>{
  check([r.netRevenuePaise,r.cogsPaise,r.otherVariablePaise].every(count));
  const margin=sum([r.netRevenuePaise,-r.cogsPaise,-r.otherVariablePaise]);
  return range+' · '+r.id+' · contribution '+money(margin)+' · '+pct(margin,r.netRevenuePaise);
 });
}
export function recipes(d,asOf){
 const nodes=new Map(unique(d.nodes).map(n=>[n.id,n]));
 const active=new Set(),costs=new Map();
 const units={g:['mass',1],kg:['mass',1000],ml:['volume',1],l:['volume',1000],each:['each',1]};
 function quantity(q,u){
  check(count(q)&&q>0&&Object.hasOwn(units,u)&&count(q*units[u][1]));
  return q*units[u][1];
 }
 function cost(n){
  check(n&&!active.has(n.id));
  if(costs.has(n.id))return costs.get(n.id);
  active.add(n.id);
  const output=quantity(n.quantity,n.unit);
  let total;
  if(n.kind==='ingredient'){
   check(count(n.pricePaise)&&day(n.priceDate)&&n.priceDate<=asOf&&n.inputs===undefined);
   total=n.pricePaise;
  }else{
   check(['recipe','batch'].includes(n.kind)&&ref(n.version)&&n.approved===true&&n.pricePaise===undefined);
   const inputs=unique(n.inputs);
   check(inputs.length>0);
   total=sum(inputs.map(line=>{
    const child=nodes.get(line.id);
    check(child&&child.kind!=='recipe');
    const input=quantity(line.quantity,line.unit);
    const value=cost(child);
    check(units[line.unit][0]===units[child.unit][0]&&count(value.total*input));
    return Math.round(value.total*input/value.output);
   }));
  }
  active.delete(n.id);
  costs.set(n.id,{total,output});return {total,output};
 }
 return [...nodes.values()].map(n=>{
  const {total,output}=cost(n);
  const line=n.id+' · '+n.kind+' · '+n.quantity+' '+n.unit+' · '+money(total);
  if(n.kind==='ingredient')return line+' · priced '+n.priceDate;
  if(n.kind==='batch')return line+' · version '+n.version;
  check(n.unit==='each'&&count(total*3));
  return line+' · version '+n.version+' · serving '+money(Math.round(total/output))+' · ×3 suggestion '+money(Math.round(total*3/output));
 });
}
