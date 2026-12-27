import {LUA_CTEX_FONTSET} from '../latex/ctex-source.mjs';

export const empty=String.raw`\documentclass[11pt]{article}
\usepackage{amsmath,amssymb,graphicx}
${LUA_CTEX_FONTSET}
\usepackage[UTF8]{ctex}
\begin{document}
\strut{}
\end{document}
`;
export const source=String.raw`\documentclass[11pt]{article}
\usepackage{amsmath,amssymb,graphicx}
\begin{document}
\section*{The shape of a wave}

A plucked string moves through a sequence of familiar shapes. Each shape is a \textit{mode}, with a frequency that depends on the length of the string and the speed of the wave.

\includegraphics[width=0.95\linewidth]{modes.png}

\subsection*{Standing waves}

Both ends of the string are fixed. For a string of length $L$, the allowed wavelengths are $\lambda_n=2L/n$. The displacement at position $x$ and time $t$ is

\[
  u_n(x,t)=A\sin\left(\frac{n\pi x}{L}\right)\cos(\omega_n t).
\]

\begin{enumerate}
  \item The first mode has a single peak at the midpoint.
  \item The second mode has a node at the midpoint.
\end{enumerate}

\subsection*{Harmonic series}

\begin{tabular}{lcc}
\hline
\textbf{Mode} & \textbf{Wavelength} & \textbf{Frequency} \\
\hline
Fundamental & $2L$ & $110$ Hz \\
Second & $L$ & $220$ Hz \\
Third & $2L/3$ & $330$ Hz \\
\hline
\end{tabular}

\medskip
Doubling the frequency raises the pitch by one octave.
\end{document}
`;

export async function sample(){
  const c=document.createElement('canvas');c.width=1836;c.height=420;
  const ctx=c.getContext('2d');
  ctx.scale(3,3);
  ctx.fillStyle='#f3f5f1';ctx.fillRect(0,0,612,140);
  for(let i=0;i<3;i++){
    ctx.save();ctx.translate(19+201*i,0);
    ctx.beginPath();ctx.strokeStyle='#a1ac9c';ctx.lineWidth=.65;
    ctx.moveTo(4,58);ctx.lineTo(168,58);ctx.stroke();
    const wave=(sign,stroke)=>{
      ctx.beginPath();
      for(let x=0;x<=164;x++)ctx.lineTo(x+4,58+sign*34*Math.sin(x/164*(i+1)*Math.PI));
      ctx.strokeStyle=stroke;ctx.lineWidth=1.9;ctx.stroke();
    };
    wave(1,'#afbfab');wave(-1,'#385a42');
    ctx.fillStyle='#385a42';
    for(let n=0;n<=i+1;n++){ctx.beginPath();ctx.arc(4+164*n/(i+1),58,2.7,0,2*Math.PI);ctx.fill();}
    ctx.font='13px Georgia';ctx.textAlign='center';ctx.fillText('Mode '+(i+1),86,119);
    ctx.restore();
  }
  const asset=await new Promise(resolve=>c.toBlob(resolve));
  return {name:'Wave motion.tex',source,assets:new Map([['modes.png',asset]]),example:true};
}
