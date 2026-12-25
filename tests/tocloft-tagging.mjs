// tocloft 3.0 closes a TOC structure with \UseTaggingSocket{struct/end}.
// Older LaTeX kernels declare tagging sockets but not struct/end, so the
// inactive \UseTaggingSocket path expands an undefined integer. Declare the
// missing 0-argument socket only when the kernel can host it and it is absent.
const firstaid = String.raw`\ifdefined\NewTaggingSocket
\ExplSyntaxOn
\socket_if_exist:nF { tagsupport/struct/end } { \NewTaggingSocket{struct/end}{0} }
\ExplSyntaxOff
\fi
`;

export function withTocloftTaggingFirstaid(source) {
  return String(source).replace(/\\usepackage(?:\[[^\]]*\])?\{tocloft\}/, match => match + '\n' + firstaid);
}
