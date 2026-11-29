import { growthReadiness, type GrowthEvidence } from './growthDisciplines.ts';
export function localProfileReadiness(profile: {connected:boolean;verifiedSource:boolean;lastSyncedAt:string|null;completenessScore:number|null} | undefined) {
 if(!profile?.connected || !profile.verifiedSource || !profile.lastSyncedAt || !Number.isFinite(Date.parse(profile.lastSyncedAt))) return null;
 const score=profile.completenessScore;
 if(score===null || !Number.isFinite(score) || score<0 || score>100) return null;
 const evidence:GrowthEvidence[]=[{source:'Verified GBP profile completeness',observedAt:profile.lastSyncedAt,passed:score===100,weight:1}];
 return {score:growthReadiness(evidence),observedAt:profile.lastSyncedAt,completeness:score,checks:1};
}
