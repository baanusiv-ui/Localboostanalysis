// Input must be the trusted authorization decision, never a request body or JWT payload.
export function ownerAssurance(access){
 return access?.aal==='aal2'||(
  access?.aal==='aal1'&&access.singleFactorVerified===true&&access.ok===true&&
  access.role==='OWNER'&&access.organizationId==='paanagam'&&access.outletId==='branch_valayapatty'
 );
}
