const firstaid = String.raw`\ifdefined\NewTaggingSocket
\ExplSyntaxOn
\socket_if_exist:nF { tagsupport/struct/end } { \NewTaggingSocket{struct/end}{0} }
\ExplSyntaxOff
\fi
`;

function withTocloftTaggingFirstaid(source) {
  return String(source).replace(/\\usepackage(?:\[[^\]]*\])?\{tocloft\}/, match => match + '\n' + firstaid);
}

module.exports = {withTocloftTaggingFirstaid};
