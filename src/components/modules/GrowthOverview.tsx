import { GROWTH_DISCIPLINES } from '../../config/growthDisciplines';
export default function GrowthOverview() {
 return <section className="space-y-4" aria-labelledby="growth-heading">
 <h2 id="growth-heading" className="text-xl font-semibold">Digital Growth Intelligence</h2>
 <p>19 optimization disciplines. Live evidence is not yet connected to this overview. Existing SEO, GEO and Google services remain available in their respective tabs.</p>
 <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
 {GROWTH_DISCIPLINES.map(([name,group])=><article key={name} className="rounded-xl border p-4"><h3 className="font-semibold">{name}</h3><p className="text-sm capitalize">{group}</p><p className="mt-2 text-sm">Insufficient data — no verified evidence in this view</p></article>)}
 </div></section>;
}
