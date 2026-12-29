import test from 'node:test';
import assert from 'node:assert/strict';
import {parseImageBlock,serializeImage,imageBoxGeometry} from '../apps/web/latex/images.mjs';
import {alignTableColumn,changeTableColumns,serializedColumnSpec} from '../apps/web/src/editor/table-columns.mjs';

const image=options=>'\\includegraphics['+options+']{x}';
const attrs=source=>parseImageBlock(source).attrs;
const edit=(source,changes)=>serializeImage({...attrs(source),...changes});
const geometry=source=>imageBoxGeometry(attrs(source),{width:200,height:100});
const near=(a,b)=>assert.ok(Math.abs(a-b)<0.001,a+' vs '+b);

test('K01 clearing a repeated height cannot restore an earlier height',()=>{
  const source=image('width=4cm,height=1cm,height=2cm');
  assert.equal(edit(source,{height:null}),image('width=4cm'));
  assert.equal(edit(source,{height:'3cm'}),source.replace('2cm','3cm'));
});
test('K02 consecutive removals at the end still commit the width edit',()=>{
  assert.equal(edit(image('width=4cm,height=2cm,clip'),{width:'5cm',height:null,clip:false}),image('width=5cm'));
});
test('K03 simultaneous inserts retain comma separators and operation order',()=>{
  for(const options of ['', 'width=2cm,']){
    assert.equal(edit(image(options),{height:'1cm',angle:'33'}),image(options+'height=1cm,angle=33'));
  }
});
test('K04 preserve explicit false flags and grouped dimensions on unrelated edits',()=>{
  const source=image('width=4cm,keepaspectratio=false,clip=false,height={ 1cm }');
  assert.equal(edit(source,{width:'5cm'}),source.replace('4cm','5cm'));
});
test('K05 editing a cropped graphic does not apply its crop again',()=>{
  const source='\\adjustbox{trim=1cm 2cm 3cm 4cm,clip}{'+image('width=4cm')+'}';
  assert.equal(edit(source,{width:'5cm'}),source.replace('width=4','width=5'));
});
test('K06 rotation keeps the raster in its original coordinate system',()=>{
  const a=geometry(image('angle=90'));
  near(a.render.width,200); near(a.render.height,100);
  near(a.width,100); near(a.totalHeight,200);
  const b=geometry(image('angle=90,width=60bp'));
  near(b.visibleBBox.width,80);near(b.visibleBBox.height,160);
});
test('K07 comment before key stays in place when changing that key',()=>{
  const source=image('width=3cm,% x=y\r\n height=1cm');
  assert.equal(attrs(source).height,'1cm');
  assert.equal(edit(source,{height:'2cm'}),source.replace('1cm','2cm'));
});
test('K08 grouped or commented boolean false does not lock the aspect ratio',()=>{
  for(const value of ['{false} ','false % comment\n']){
    const source=image('width=3cm,height=1cm,keepaspectratio='+value);
    assert.equal(attrs(source).keepAspect,false);
    near(geometry(source).width,3*96/2.54);
  }
});
test('K09 a TeX pica is twelve TeX points',()=>{
  near(geometry(image('width=80pc')).width,geometry(image('width=960pt')).width);
});
test('K10 alignment follows physical columns inside repeated groups',()=>{
  assert.equal(alignTableColumn('*{2}{c}r',0,'left'),'lcr');
  assert.equal(alignTableColumn('*{2}{c}r',2,'center'),'ccc');
});
test('K11 paragraph alignment retains unrelated declarations',()=>{
  const source='>{\\bfseries}p{2cm}l';
  const center=alignTableColumn(source,0,'center');
  assert.ok(center.includes('>{\\bfseries}'));
  assert.equal(alignTableColumn(center,0,'left'),source);
});
test('K12 column edits keep declarations on their owning columns',()=>{
  const source='>{\\itshape}l<{!}r';
  assert.equal(changeTableColumns(source,0,1),'r');
  assert.equal(changeTableColumns(source,0,0,'c'),'c'+source);
  assert.equal(changeTableColumns(source,1,1,'c'),'>{\\itshape}l<{!}cr');
});
test('K13 grid rules go between physical columns outside their declarations',()=>{
  assert.equal(serializedColumnSpec('>{\\itshape}l<{!}r',{border:'grid'}),'|>{\\itshape}l<{!}|r|');
  assert.equal(serializedColumnSpec('*{2}{c}r',{border:'grid'}),'|c|c|r|');
});
test('K14 changing baseline, cropping, or adding margin never stretches pixels',()=>{
  for(const option of ['valign=M','trim=10bp 0bp 20bp 0bp,clip','margin=2bp']){
    const {render}=geometry('\\adjustbox{'+option+'}{'+image('')+'}');
    near(render.width,200);near(render.height,100);
  }
});
test('K15 outer clip stays independent of default or edited inner clip',()=>{
  const source='\\adjustbox{max width=2cm}{'+image('width=1cm')+'}';
  assert.equal(edit(source,{clip:null}),source);
  assert.equal(edit(source,{clip:true}),source.replace('1cm','1cm,clip'));
});
