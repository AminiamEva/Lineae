const base='\\documentclass{article}\n% header\n\\newcommand{\\custom}[1]{#1}\n\\begin{document}\nFirst alpha $x^2$ omega.\n\nSecond beta paragraph.\n\nThird \\mbox{protected} tail.\n% tail\n\\end{document}\n';
const raw='\\begin{opaque}keep \\custom{verbatim} % opaque comment\n\t symbols: \\% \\_ \\{ \\}  \n\\end{opaque}\n';
const tail=x=>base.replace('\\end{document}',x+'\\end{document}');
const variants=[
 ['tail',tail(raw)],
 ['before',base.replace('First alpha',raw+'\nFirst alpha')],
 ['between',base.replace('First alpha','Intro paragraph.\n\n'+raw+'\nFirst alpha')],
 ['multiple',base.replace('First alpha',raw+'\nFirst alpha').replace('\\end{document}',raw+'\\end{document}')],
 ['nested',tail('\\begin{outer}\n'+raw+'\\end{outer}\n')],
 ['contiguous',tail(raw+raw)],
 ['comment-adjacent',tail('% before unknown\n'+raw+'% after unknown\n')],
 ['math-adjacent',tail('\\[x+1\\]\n'+raw)],
 ['paragraph-adjacent',tail(raw+'\nFinal normal paragraph.\n')],
 ['empty',tail('\\begin{opaque}\\end{opaque}\n')],
 ['nonstandard',tail('\\begin{opaque-star*}safe\\end{opaque-star*}\n')],
 ['long',tail(raw.replace('keep','keep '.repeat(1000)))],
 ['crlf',tail(raw).replaceAll('\n','\r\n')],
 ['bom-crlf','\uFEFF'+tail(raw).replaceAll('\n','\r\n')],
 ['mixed',tail(raw.replaceAll('\n','\r\n')).replace('% header\n','% header\r\n')],
 ['compilable',tail(raw).replace('\\begin{document}','\\newenvironment{opaque}{}{}\n\\begin{document}')],
 ['unclosed',tail('\\begin{opaque}unclosed\n'),true],
 ['mismatched',tail('\\begin{opaque}wrong\\end{other}\n'),true],
 ['crossed',tail('\\begin{a}\\begin{b}wrong\\end{a}\\end{b}\n'),true],
 ['unclosed-group',tail('\\begin{opaque}{wrong\\end{opaque}\n'),true],
];
function expected(source,action){const eol=source.includes('omega.\r\n')?'\r\n':'\n';
 if(action==='cross-delete')return source.replace('alpha $x^2$ omega.'+eol+eol+'Second','');
 return source.replace('omega.'+eol+eol+'Second','omega.Second');
}
module.exports={variants:variants.map(([name,source,invalid=false],i)=>({name,source,invalid,action:['backspace','delete-join','cross-delete'][i%3]})),expected};
