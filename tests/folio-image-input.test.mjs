import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {addImage,openFiles,saveFiles,resolveImage} from '../apps/web/folio/files.mjs';
import {clipboardPictures,stagePictures} from '../apps/web/folio/image-input.mjs';
import {nativeAttachedSnapshot} from '../apps/web/src/typesetting/rtex/project-snapshot.mjs';

const bytes=await readFile('apps/web/assets/brand/lineae-logo.png');
const png=name=>new File([bytes],name,{type:'image/png'});
const source='\\documentclass{article}\r\n\\usepackage{graphicx}\r\n\\graphicspath{{图/}}\r\n\\begin{document}\r\nBody.\r\n\\end{document}';
const stage=(project,files,opts={})=>stagePictures(project,source,files,{t:x=>x,current:()=>true,...opts});
const writtenImage=path=>'\\includegraphics[width=0.6\\linewidth]{'+path+'}';
const reopen=async out=>openFiles([new File([out.blob],out.name)]);

test('two pasted pictures with identical names are a single staged batch, never an implicit overwrite',async()=>{
  const p={name:'main.tex',path:'稿/main.tex',source,assets:new Map([['稿/图/a.png',png('a.png')]])};
  const first=png('a.png'),second=png('a.png');
  const clipboard={items:[first,second].map(file=>({kind:'file',getAsFile:()=>file})),files:[first,second]};
  const batch=await stage(p,clipboardPictures(clipboard));
  assert.deepEqual(batch.paths,['图/a-2.png','图/a-3.png']);
  assert.equal(p.assets.size,1);
  Object.assign(p,batch.staged);
  assert.equal(resolveImage(p,'a-3.png'),second);
  const edited=source.replace('Body.',batch.paths.map(writtenImage).join('\r\n\r\n'));
  const saved=await reopen(await saveFiles(p,edited,true));
  assert.equal(saved.source,edited);
  assert.deepEqual([...saved.assets.keys()].sort(),['稿/图/a-2.png','稿/图/a-3.png','稿/图/a.png']);
  assert.deepEqual(Buffer.from(await resolveImage(saved,'a-2').arrayBuffer()),bytes);
  const undone=await reopen(await saveFiles(p,source,true));
  assert.deepEqual([...undone.assets.keys()],['稿/图/a.png']);
});

test('project insertion uses master-relative paths, preserving a namesake beside a child',async()=>{
  const p={path:'paper/chapter/body.tex',entry:{mainFile:'paper/main.tex',source},assets:new Map([['paper/chapter/plot.png',png('other.png')]])};
  const file=png('plot.png'),written=[];
  const {paths,staged}=await stage(p,[file],{persist:async()=> 'paper/图/plot.png',written});
  assert.deepEqual(paths,['图/plot.png']);
  assert.deepEqual(written,['paper/图/plot.png']);
  assert.equal(resolveImage({...p,...staged},paths[0]),file);
  const sibling={path:'paper/main.tex',source:source.replace('图/','../shared/'),assets:new Map()};
  const rel=addImage(sibling,file);
  assert.equal(rel,'../shared/plot.png');
  assert.equal(resolveImage(sibling,rel),file);
});

test('invalid batch writes nothing and a stale project write cannot reach a later target',async()=>{
  const p={path:'main.tex',assets:new Map()};
  const written=[];
  const persist=async file=>file.name;
  await assert.rejects(stage(p,[png('first.png'),new File(['x'],'bad.png')],{persist,written}),/Invalid/);
  await assert.rejects(stage(p,[png('first.png'),new File(['x'],'bad.svg',{type:'image/svg+xml'})],{persist,written}),/PNG/);
  assert.deepEqual(written,[]);
  let active=true;
  const files=[png('one.png'),png('two.png')];
  const stale=await stage(p,files,{current:()=>active,written,persist:async file=>{active=false;return file.name;}});
  assert.equal(stale,undefined);
  assert.deepEqual(written,['one.png']);
  assert.equal(p.assets.size,0);
});

test('native input checks image and aggregate limits before writing a batch',async()=>{
  const written=[];
  const options={native:true,persist:async file=>file.name,written};
  const p={path:'main.tex',assets:new Map()};
  await assert.rejects(stage(p,[png('a.png'),{size:16*1024*1024+1}],options),/16 MB/);
  p.assets.set('old.jpg',{size:64*1024*1024-bytes.length-10});
  await assert.rejects(stage(p,[png('a.png')],options),/64 MB/);
  p.assets=new Map(Array.from({length:510},(_,n)=>['img'+n+'.png',png('x.png')]));
  await assert.rejects(stage(p,[png('a.png'),png('b.png')],options),/512 file/);
  assert.deepEqual(written,[]);
  await stage(p,[png('a.png')],options);
  assert.deepEqual(written,['a.png']);
});

test('export static format inputs exactly with their graphicx derivative, including standalone snapshots',async()=>{
  for(const standalone of [false,true]){
    const p={name:'main.tex',path:'main.tex',assets:new Map([['图/photo.webp',new Blob(['prior'])]]),source};
    if(standalone)p.attachedSnapshot=(text,assets)=>nativeAttachedSnapshot(text,[...assets],{filename:p.name,engine:'lualatex'});
    const path=addImage(p,png('photo.png'),source,new File(['original'],'photo.webp',{type:'image/webp'}));
    const edited=source.replace('Body.',writtenImage(path));
    const out=await reopen(await saveFiles(p,edited,true));
    assert.equal(await out.assets.get('图/photo-2.webp').text(),'original');
    assert.deepEqual(Buffer.from(await out.assets.get('图/photo.png').arrayBuffer()),bytes);
    if(!standalone)assert.equal(await out.assets.get('图/photo.webp').text(),'prior');
    const undo=await reopen(await saveFiles(p,source,true));
    assert.ok(!undo.assets.has('图/photo-2.webp')&&!undo.assets.has('图/photo.png'));
    assert.equal(await p.assets.get('图/photo-2.webp').text(),'original');
  }
});
