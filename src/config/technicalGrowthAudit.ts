export const TECHNICAL_AUDIT_CHECKS = [
{id:'performance',title:'Mobile and desktop performance',evidence:'PageSpeed Insights or Lighthouse report with URL and date',action:'Measure both device categories and address reported bottlenecks.'},
{id:'vitals',title:'Core Web Vitals',evidence:'Field LCP, INP and CLS; label lab results separately',action:'Improve slow rendering, interaction delays and layout shifts.'},
{id:'indexing',title:'Search indexing',evidence:'Authorized Search Console URL inspection',action:'Resolve confirmed indexing exclusions and canonical conflicts.'},
{id:'metadata',title:'Page metadata',evidence:'Public HTML title, description and canonical URL',action:'Add unique relevant titles and descriptions and correct canonicals.'},
{id:'schema',title:'Structured data',evidence:'Public JSON-LD and validation report',action:'Validate accurate Restaurant or LocalBusiness details.'},
{id:'crawl',title:'Crawlability',evidence:'Public robots.txt, sitemap and HTTP response evidence',action:'Resolve unintended crawl blocks and invalid sitemap URLs.'},
{id:'languages',title:'Tamil and English SEO',evidence:'Public language attributes and alternate URLs where applicable',action:'Set accurate language metadata and reciprocal hreflang for separate localized URLs.'},
{id:'images',title:'Image SEO',evidence:'Public image markup, dimensions, alt text and transfer sizes',action:'Provide meaningful alt text for informative images and optimize delivery.'}
] as const;
