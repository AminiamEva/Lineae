// Shared fixtures for step 15. The matrix crosses the stock classes with the
// page-model options that must share one pagination input. Every generated
// document carries English, Chinese and mixed CJK-Latin titles, TOC titles,
// captions, headers/footers and body text; long titles, math, a figure/table
// pair per language, titlesec or titleps, titletoc or tocloft, appendix and a
// local changepage block.
export const CLASS_NAMES = ['article', 'report', 'book'];
export const SIDES = ['oneside', 'twoside'];
export const COLUMNS = ['onecolumn', 'twocolumn'];
export const ORIENTATIONS = ['portrait', 'landscape'];
export const PAPERS = ['standard', 'custom'];

let serial = 0;
export const jointCases = [];
for (const className of CLASS_NAMES) for (const side of SIDES) for (const columns of COLUMNS)
  for (const orientation of ORIENTATIONS) for (const paper of PAPERS) {
    const chaptered = className !== 'article';
    jointCases.push({
      id: `${className}-${side}-${columns}-${orientation}-${paper}`,
      className, side, columns, orientation, paper, chaptered,
      // titleps and titlesec cannot coexist (titleps rejects titlesec), so the
      // header axis alternates the two supported real combinations.
      header: serial % 2 ? 'titleps' : 'titlesec',
      toc: serial % 3 === 0 ? 'tocloft' : 'titletoc',
      frontmatter: className === 'book' && serial % 4 === 3,
      serial: serial++,
    });
  }

const bodyParagraph = language => {
  if (language === 'zh') return '中文正文段落用于检查逐页排版、分页位置和页眉页脚。' +
    '这是一段较长的中文文字，包含行内公式 $x^2+y^2=z^2$ 以及英文 word 和数字 2026。';
  if (language === 'mixed') return 'Mixed 混排 body paragraph with 中文 and English words, inline math $a+b=c$, ' +
    'and enough repeated text to wrap across several lines on the page model.';
  return 'English body paragraph for per-page layout, pagination, running heads and footers. ' +
    'It contains inline math $x^2+y^2=z^2$ and deliberately repeated words to wrap across several lines.';
};

const headingCommand = (spec, language, suffix) => {
  const command = spec.chaptered ? 'chapter' : 'section';
  const text = language === 'zh'
    ? `中文${spec.chaptered ? '章' : '节'}标题 ${suffix} 长标题测试 with English and math $x^2$`
    : language === 'mixed'
      ? `第 ${suffix} 章 Methods 方法 and a deliberately long mixed CJK–Latin title $a+b$`
      : `English ${command} title ${suffix} with a deliberately long span that wraps across several lines and math $x^2+y^2=z^2$`;
  const short = language === 'zh' ? `短标${suffix}` : language === 'mixed' ? `混排短标${suffix}` : `Short ${suffix}`;
  return {command, text, short};
};

export function jointDocument(spec) {
  const options = [spec.paper === 'standard' ? 'a4paper' : null, '10pt', spec.side, spec.columns].filter(Boolean);
  const geometry = spec.paper === 'custom'
    ? ['papersize={170mm,240mm}', 'left=18mm', 'right=20mm', 'top=22mm', 'bottom=20mm']
    : ['a4paper', 'left=20mm', 'right=22mm', 'top=24mm', 'bottom=22mm'];
  if (spec.orientation === 'landscape') geometry.push('landscape');
  geometry.push('headheight=14pt', 'headsep=18pt', 'footskip=27pt', 'columnsep=18pt');

  const preamble = [
    `\\documentclass[${options.join(',')}]{${spec.className}}`,
    `\\usepackage[${geometry.join(',')}]{geometry}`,
    '\\usepackage{xeCJK}',
    '\\setCJKmainfont{FandolSong}',
    '\\setCJKsansfont{FandolHei}',
    '\\usepackage{graphicx}',
    '\\usepackage{appendix}',
    '\\usepackage{changepage}',
    '\\usepackage{lastpage}',
    spec.header === 'titlesec' ? '\\usepackage[explicit]{titlesec}' : '\\usepackage{titleps}',
    spec.toc === 'tocloft' ? '\\usepackage{tocloft}' : '\\usepackage{titletoc}',
    spec.header === 'titlesec' ? '\\usepackage{fancyhdr}' : null,
  ].filter(Boolean);

  if (spec.header === 'titlesec') {
    preamble.push(
      '\\titleformat{\\section}[hang]{\\normalfont\\Large\\bfseries}{\\thesection}{0.8em}{#1}',
      '\\titleformat{\\subsection}[runin]{\\normalfont\\large\\bfseries}{\\thesubsection}{0.6em}{#1}',
      '\\titlespacing*{\\section}{0pt}{3.5ex plus 1ex minus .2ex}{2.3ex plus .2ex}',
      '\\titlespacing*{\\subsection}{0pt}{3.25ex plus 1ex minus .2ex}{1.5ex plus .2ex}',
    );
    if (spec.chaptered) preamble.push(
      '\\titleformat{\\chapter}[display]{\\normalfont\\Huge\\bfseries}{\\chaptername\\ \\thechapter}{20pt}{#1}',
      '\\titlespacing*{\\chapter}{0pt}{50pt}{40pt}',
    );
    preamble.push(
      '\\pagestyle{fancy}', '\\fancyhf{}',
      spec.side === 'twoside'
        ? '\\fancyhead[LE]{\\small 英文页眉 English header}\\fancyhead[RO]{\\small 中文页眉 混排 Header}'
        : '\\fancyhead[L]{\\small 英文页眉 English header}\\fancyhead[R]{\\small 中文页眉 混排 Header}',
      '\\fancyfoot[C]{\\small Page \\thepage\\ of \\pageref{LastPage} 第 \\thepage\\ 页}',
    );
  } else {
    preamble.push(
      '\\newpagestyle{joint}[\\small]{\\sethead[中文页眉 English header][Mixed 混排][\\thesection]' +
      '{English header 英文页眉}{}{\\thesection}' +
      '\\setfoot{}{Page \\usepage}{}\\headrule}',
      '\\pagestyle{joint}',
    );
  }

  if (spec.toc === 'titletoc') {
    preamble.push(
      '\\titlecontents{section}[1em]{\\addvspace{2pt}\\bfseries}{\\contentslabel{1.5em}}{}{\\titlerule*[1pc]{.}\\contentspage}',
      '\\titlecontents{subsection}[2.5em]{}{\\contentslabel{2em}}{}{\\titlerule*[0.8pc]{.}\\contentspage}',
      '\\titlecontents{figure}[1.5em]{}{\\contentslabel{2em}}{}{\\titlerule*[0.8pc]{.}\\contentspage}',
      '\\titlecontents{table}[1.5em]{}{\\contentslabel{2em}}{}{\\hfill\\contentspage}',
    );
  } else {
    preamble.push(
      '\\cftsetindents{section}{1em}{1.5em}',
      '\\renewcommand{\\cftsecdotsep}{6}',
      '\\cftsetindents{subsection}{2.5em}{2em}',
      '\\cftsetindents{figure}{1.5em}{2em}',
      '\\cftsetindents{table}{1.5em}{2em}',
    );
  }
  preamble.push('\\usepackage[hidelinks,pdfpagelabels=true]{hyperref}');

  const body = [];
  if (spec.frontmatter) body.push('\\frontmatter');
  body.push('\\tableofcontents', '\\listoffigures', '\\listoftables');
  if (spec.frontmatter) body.push('\\mainmatter');

  const languages = ['en', 'zh', 'mixed'];
  for (const [index, language] of languages.entries()) {
    const {command, text, short} = headingCommand(spec, language, String(index + 1));
    body.push(`\\${command}[${short}]{${text}}`);
    body.push(bodyParagraph(language));
    body.push(bodyParagraph(language));
    if (index === 0) {
      body.push('\\[ E=mc^2 \\]');
      body.push('\\subsection{English subsection with a long title and math $e^{i\\pi}+1=0$}');
      body.push(bodyParagraph(language));
      body.push('\\begin{adjustwidth*}{1cm}{-1cm}', bodyParagraph(language), '\\end{adjustwidth*}');
      body.push('\\begin{figure}[htbp]', '\\centering', '\\includegraphics[width=1.6cm]{logo.png}',
        '\\caption[Short English figure]{English figure caption 中文说明 with math $x$}', '\\end{figure}');
      body.push('\\begin{table}[htbp]', '\\centering', '\\begin{tabular}{ll}', 'A & B \\\\', 'C & D \\\\',
        '\\end{tabular}', '\\caption[Short English table]{English table caption 中文说明}', '\\end{table}');
    } else if (index === 1) {
      body.push('\\subsection{中文小节 with English words and $x^2$}');
      body.push(bodyParagraph(language));
      body.push('\\begin{figure}[htbp]', '\\centering', '\\includegraphics[width=1.6cm]{logo.png}',
        '\\caption[插图短标题]{中文图题 English caption with math $y$}', '\\end{figure}');
      body.push('\\begin{table}[htbp]', '\\centering', '\\begin{tabular}{ll}', '甲 & 乙 \\\\', '丙 & 丁 \\\\',
        '\\end{tabular}', '\\caption[表格短标题]{中文表题 English caption}', '\\end{table}');
    } else {
      body.push('\\subsection{混合小节 Mixed subsection with 中文 and $a+b$}');
      body.push(bodyParagraph(language));
      body.push('\\begin{figure}[htbp]', '\\centering', '\\includegraphics[width=1.6cm]{logo.png}',
        '\\caption[Mixed figure 短标题]{Mixed 混排 figure caption 中英文 with math $z$}', '\\end{figure}');
      body.push('\\begin{table}[htbp]', '\\centering', '\\begin{tabular}{ll}', 'X & Y \\\\', 'Z & W \\\\',
        '\\end{tabular}', '\\caption[Mixed table 短标题]{Mixed 混排 table caption 中英文}', '\\end{table}');
    }
  }
  body.push('\\appendix');
  body.push(spec.chaptered ? '\\chapter{Appendix Alpha 附录 with a long mixed title $\\alpha$}'
    : '\\section{Appendix Alpha 附录 with a long mixed title $\\alpha$}');
  body.push(bodyParagraph('mixed'));

  return [...preamble, '\\begin{document}', ...body, '\\end{document}', ''].join('\n');
}

export const representativeArticle = jointCases.find(item => item.id === 'article-oneside-onecolumn-portrait-standard');
export const representativeReport = jointCases.find(item => item.id === 'report-twoside-twocolumn-landscape-custom');
export const representativeBook = jointCases.find(item => item.id === 'book-twoside-onecolumn-portrait-standard');



