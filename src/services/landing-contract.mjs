export const landingPaths=['/en/menu','/valayapatty-cafe','/ta/menu','/hi/menu'];
export const robotTokens=['index','noindex','follow','nofollow','nosnippet','none','all'];
export const faqStates=['invalid_question','duplicate','missing_answer','answer_present'];
export function directives(value){
 const tokens=(value??'').toLowerCase().split(/[\s,]+/);
 return robotTokens.filter(t=>tokens.includes(t));
}
export function conflicts(tokens){
 const has=t=>tokens.includes(t);
 return (has('all')||has('index'))&&(has('none')||has('noindex')) ||
        (has('all')||has('follow'))&&(has('none')||has('nofollow'));
}
