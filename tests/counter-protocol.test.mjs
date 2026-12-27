import test from 'node:test';
import assert from 'node:assert/strict';
import {counterProfile,formatCounter} from '../apps/web/latex/counter-profile.mjs';
import {counterDeclarationAt,applyCounterDeclaration} from '../apps/web/latex/counter-declarations.mjs';

const source=(preamble,counters={})=>{
  const profile=counterProfile(preamble);
  return {profile,counters:{section:0,chapter:0,equation:0,figure:0,table:0,...profile.initialCounters,...counters},format:(name,extra={})=>formatCounter(name,{...profile.initialCounters,...counters,...extra},profile)};
};

test('counter declarations replay new/set/add/step and stage counters',()=>{
  const declaration=counterDeclarationAt('\\addtocounter{equation}{3}',0);
  assert.deepEqual([declaration.kind,declaration.key,declaration.value],['addtocounter','equation','3']);
  const p=source(String.raw`\newcounter{foo}[section]\setcounter{foo}{2}\addtocounter{foo}{3}\stepcounter{foo}\renewcommand{\thefoo}{\thesection-\arabic{foo}}`);
  assert.equal(p.profile.resets.foo,'section');
  assert.equal(p.profile.initialCounters.foo,6);
  assert.equal(p.format('foo',{section:2}),'2-6');
});

test('counterwithin star only changes resets; non-star changes format',()=>{
  const starred=source(String.raw`\counterwithin*{equation}{section}`);
  assert.equal(starred.profile.resets.equation,'section');
  assert.equal(starred.profile.formats.equation,undefined);
  assert.equal(starred.format('equation',{section:2,equation:4}),'4');
  const normal=source(String.raw`\counterwithin{equation}{section}`);
  assert.equal(normal.profile.formats.equation,String.raw`\thesection.\arabic{equation}`);
  assert.equal(normal.format('equation',{section:2,equation:4}),'2.4');
  const without=source(String.raw`\counterwithin{equation}{section}\counterwithout*{equation}{section}`);
  assert.equal(without.profile.resets.equation,null);
  assert.equal(without.profile.formats.equation,String.raw`\thesection.\arabic{equation}`);
});

test('alias counters share the parent value but keep their own format',()=>{
  const p=source(String.raw`\newaliascnt{foo}{section}\renewcommand{\thefoo}{F\arabic{foo}}`);
  assert.equal(p.profile.aliases.foo,'section');
  assert.equal(p.format('foo',{section:3}),'F3');
  const replay=source('\\newaliascnt{foo}{section}\\stepcounter{foo}\\addtocounter{foo}{3}');
  assert.equal(replay.format('section'),'4');
  assert.equal(replay.format('foo'),'4');
});

test('fnsymbol, alphalph and value-based formats',()=>{
  const p=source(String.raw`\renewcommand{\theequation}{\fnsymbol{equation}}\renewcommand{\thefigure}{\alphalph{figure}}`);
  assert.equal(p.format('equation',{equation:1}),'*');
  assert.equal(p.format('equation',{equation:4}),'§');
  assert.equal(p.format('figure',{figure:26}),'z');
  assert.equal(p.format('figure',{figure:27}),'aa');
  assert.equal(p.format('figure',{figure:52}),'az');
  assert.equal(formatCounter('section',{section:27},{formats:{section:'\\AlphAlph{section}'}}),'AA');
  assert.equal(formatCounter('section',{section:27},{formats:{section:'\\alph{section}'}}),'');
  assert.equal(formatCounter('section',{section:5},{formats:{section:'\\value{section}'}}),'5');
});

test('fmtcount number words and ordinals are language-aware',()=>{
  assert.equal(formatCounter('section',{section:21},{formats:{section:'\\numberstring{section}'},language:'english'}),'twenty-one');
  assert.equal(formatCounter('section',{section:21},{formats:{section:'\\Numberstring{section}'},language:'english'}),'Twenty-one');
  assert.equal(formatCounter('section',{section:3},{formats:{section:'\\ordinalstring{section}'},language:'english'}),'third');
  assert.equal(formatCounter('section',{section:21},{formats:{section:'\\ordinalstring{section}'},language:'english'}),'twenty-first');
  assert.equal(formatCounter('section',{section:3},{formats:{section:'\\ordinalnum{section}'},language:'english'}),'3rd');
  assert.equal(formatCounter('section',{section:21},{formats:{section:'\\numberstring{section}'},language:'german'}),'einundzwanzig');
  assert.equal(formatCounter('section',{section:3},{formats:{section:'\\ordinalnum{section}'},language:'german'}),'3.');
});

test('declarations apply to a live counter map in source order',()=>{
  const profile=counterProfile(''),counters={equation:0};
  for(const text of [String.raw`\setcounter{equation}{4}`,String.raw`\addtocounter{equation}{2}`,String.raw`\stepcounter{equation}`]){
    const declaration=counterDeclarationAt(text,0);assert.ok(declaration);applyCounterDeclaration(profile,counters,declaration);
  }
  assert.equal(counters.equation,7);
});
