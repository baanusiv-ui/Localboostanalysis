// POS-only aggregate, no customer names, mobile numbers, customer IDs or inferred marketing consent.
export function coverageDay(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)throw Error('Invalid day');
 return value;
}
export function parseReceiptCoverageSummary(value){
 if(value===null)return null;
 const {businessDay,revision,grossVerifiedBills,receiptConsentedBills,unidentifiedBills,distinctConsentedContacts}=value;
 coverageDay(businessDay);
 if(!Number.isSafeInteger(revision)||revision<=0||![grossVerifiedBills,receiptConsentedBills,unidentifiedBills,distinctConsentedContacts].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000)||
 receiptConsentedBills+unidentifiedBills!==grossVerifiedBills||distinctConsentedContacts>receiptConsentedBills)throw Error('Invalid receipt coverage');
 return {businessDay,revision,grossVerifiedBills,receiptConsentedBills,unidentifiedBills,distinctConsentedContacts};
}
