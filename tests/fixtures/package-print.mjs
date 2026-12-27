import {commonPackageSpecimens as common} from './common-package-specimens.mjs';

// Every print target must retain its own spelling. Grouped brackets and a
// comment between a command and its option exercise the source boundaries.
const variants={
  makeidx:['Indexed sample','First\\index{Alpha}.\\printindex After.'],
  imakeidx:['Indexed sample','First\\index[terms]{Alpha}.\\printindex % keep\n [terms]After.'],
  index:['Ada Lovelace','First\\index[people]{Ada}.\\printindex[people]After.'],
  biblatex:['See','First\\autocite{sample}.\\printbibliography[title={Items [A]},heading=bibintoc]After.'],
  'biblatex-chicago':['Chicago author-date','First\\autocite{sample}.\\printbibliography[title={Articles}]After.'],
  'europasscv-bibliography':['Publications','First.\\printbiblist[title={Short labels}]{shorthand}After.'],
  nomencl:['A length','First\\nomenclature[A]{$x$}{Position}.\\printnomenclature[2cm]After.'],
  glossaries:['expands on first use','First \\gls{sample}.\\printnoidxglossaries After.'],
};
export const printExamples=Object.entries(variants).flatMap(([name,[lead,pair]])=>{
  const example=common[name];
  return [example.body,pair].map((body,i)=>({
    ...example,name,options:example.opt,body,combined:!!i,lead:i?'First':lead,
    output:body.includes('\\print')?body.slice(body.indexOf('\\print')).replace(/ ?After\.$/,''):null,
  }));
});
