import {getLanguage,t} from './i18n.mjs';
import {toTraditional} from './traditional.mjs';
import {TEMPLATE_CATEGORIES,TEMPLATE_SUBCATEGORIES,TEMPLATE_SCENES,TEMPLATE_PAPERS,TEMPLATE_LAYOUTS} from '../project/project-templates.mjs';

import {languages,templateLanguages} from './template-editions.mjs';
export const featuredIds=['meeting-minutes-zh','resume-zh','course-exam-zh','essay-collection-zh','twocolumn-paper-en'];
const front=['business-plan-zh','formal-letter-en','technical-manual-zh','critical-reading-zh','physics-lab-zh'];
const categoryIds=Object.keys(TEMPLATE_CATEGORIES);
const normalize=text=>toTraditional(text.normalize('NFKD')).replace(/\p{Diacritic}/gu,'').toLowerCase();

export function templateFilter(query,kind='all',options={}) {
  const terms=normalize(query).trim().split(/\s+/).filter(Boolean);
  return item=>{
    if(kind&&kind!=='all'&&item.kind!==kind)return false;
    if(options.scene&&!item.scenes?.includes(options.scene))return false;
    if(options.language&&!templateLanguages(item).includes(options.language))return false;
    for(const field of ['layout','paper','engine','subcategory']){
      if(options[field]&&options[field]!==item[field])return false;
    }
    if(options.license&&options.license!==(item.license??'unverified'))return false;
    if(!terms.length)return true;
    const haystack=normalize([item.name.zh,item.name.en,item.category,item.engine,
      item.description?.zh,item.description?.en,item.license,item.entry,item.filename,item.sourceFile,
      ...(item.dependencies??[]),...(item.files??[]).map(file=>file.path??file),
      item.officialClass,item.source?.author,item.source?.package,item.source?.file,
      TEMPLATE_CATEGORIES[item.category],TEMPLATE_SUBCATEGORIES[item.subcategory],
      TEMPLATE_LAYOUTS[item.layout],TEMPLATE_PAPERS[item.paper],...templateLanguages(item).map(code=>languages[code]),
      ...(item.scenes??[]).map(id=>TEMPLATE_SCENES[id]),...(item.tags??[]),
    ].flat().join(' '));
    return terms.every(term=>haystack.includes(term));
  };
}

export function browseTemplates(entries,{category='all',query='',filters={},sort='recommended',recent=[]}={}) {
  const candidates=category==='recent'
    ?[...new Set(recent)].map(id=>entries.find(item=>item.id===id)).filter(Boolean)
    :entries.filter(item=>category==='all'||item.category===category);
  const items=candidates.filter(templateFilter(query,filters.kind,filters));
  if(sort==='name'){
    const collator=new Intl.Collator(getLanguage(),{numeric:true});
    return items.sort((a,b)=>collator.compare(t(a.name.zh,a.name.en),t(b.name.zh,b.name.en)));
  }
  if(sort==='category')return items.sort((a,b)=>categoryIds.indexOf(a.category)-categoryIds.indexOf(b.category));
  if(category==='all'&&!query.trim()&&!Object.values(filters).some(Boolean)){
    // Keep the catalog order below the first row, without duplicating any item.
    const rank=item=>front.includes(item.id)?front.indexOf(item.id):front.length;
    items.sort((a,b)=>rank(a)-rank(b));
  }
  return items;
}
