import test from 'node:test'
import assert from 'node:assert/strict'
import { Marp } from '@marp-team/marp-core'
import layout from '../engine/layout.mjs'

function render(source) {
  const diagnostics=[]
  const marp=new Marp({html:true,inlineSVG:true}).use(layout,{onDiagnostic:d=>diagnostics.push(d)})
  return {...marp.render(source),diagnostics}
}
const options = (html,id) => JSON.parse(html.match(new RegExp(`data-edit-id="${id}"[^>]*data-edit-options="([^"]*)"`))[1].replaceAll('&quot;','"').replaceAll('&#39;',"'").replaceAll('&amp;','&'))

test('text rendering keeps explicit typed styles and leaves inherited values absent',()=>{
  const {html,diagnostics}=render('::: box id=styled font=31 font_family="Georgia, serif" bold=true italic=false underline=true strike=true color=#123456 align=right stage=2\nStyle **content**\n:::\n::: caption id=inherited\nCaption\n:::')
  assert.deepEqual(diagnostics,[])
  assert.deepEqual(options(html,'styled'),{id:'styled',font:31,font_family:'Georgia, serif',bold:true,italic:false,underline:true,strike:true,color:'#123456',align:'right',stage:2})
  assert.deepEqual(options(html,'inherited'),{id:'inherited'})
  assert.match(html,/font-family:&quot;Georgia&quot;, serif/)
  assert.match(html,/font-weight:700/)
  assert.match(html,/font-style:normal/)
  assert.match(html,/text-decoration-line:underline line-through/)
  assert.match(html,/color:#123456/)
  assert.match(html,/text-align:right/)
  assert.match(html,/data-stages="0,2"/)
})

test('character, paragraph and text box options render as inline styles',()=>{
  const {html,diagnostics}=render('::: box id=pub height=300 align=justify letter_spacing=1.5 caps=small-caps line_height=1.4 space_before=4 space_after=12 highlight=#ff0 valign=bottom padding=8,12,8,16\nFirst **run**\n\nSecond\n:::\n::: caption id=upper caps=upper padding=6 highlight=none\nCaption\n:::')
  assert.deepEqual(diagnostics,[])
  assert.deepEqual(options(html,'pub'),{id:'pub',height:300,align:'justify',letter_spacing:1.5,caps:'small-caps',line_height:1.4,space_before:4,space_after:12,highlight:'#ffff00',valign:'bottom',padding:[8,12,8,16]})
  const style=html.match(/data-edit-id="pub"[^>]*style="([^"]*)"/)[1]
  for(const rule of ['text-align:justify','letter-spacing:1.5px','font-variant-caps:small-caps','line-height:1.4','--para-before:4px;--para-after:12px','--text-highlight:#ffff00','display:flex;flex-direction:column;justify-content:flex-end','padding:8px 12px 8px 16px;box-sizing:border-box'])assert.ok(style.includes(rule),rule)
  assert.match(html,/data-edit-id="pub"[^>]*data-para-spacing="true"/)
  assert.match(html,/<p><span class="text-highlight">First <strong>run<\/strong><\/span><\/p>/)
  const caption=html.match(/data-edit-id="upper"[^>]*style="([^"]*)"/)[1]
  for(const rule of ['text-transform:uppercase','--text-highlight:transparent','padding:6px;box-sizing:border-box'])assert.ok(caption.includes(rule),rule)
  assert.doesNotMatch(html.slice(html.indexOf('data-edit-id="upper"')),/class="text-highlight"/)
  const shorthand=render('::: box id=right-side valign=center height=200\nText\n:::\n::: caption left\nLegacy\n:::').html
  assert.doesNotMatch(shorthand.match(/data-edit-id="right-side"[^>]*style="([^"]*)"/)[1],/text-align/,'Only a bare word sets the legacy alignment shorthand')
  assert.match(shorthand,/class="layout-caption"[^>]*style="[^"]*text-align:left/)
})

test('invalid formatting options are reported and not rendered',()=>{
  const {html,diagnostics}=render('::: box id=bad caps=shout valign=middle padding=1,2 line_height=9 letter_spacing=x highlight=yellow align=distributed\nText\n:::')
  assert.deepEqual(diagnostics.map(d=>d.message.split(/[.:]/)[0]).sort(),['Invalid align','Invalid caps','Invalid highlight','Invalid letter_spacing','Invalid line_height','Invalid padding','Invalid valign'])
  assert.deepEqual(options(html,'bad'),{id:'bad'})
})

test('all authored containers can carry stages, and slide metadata maps insertion lines',()=>{
  const source='---\nmarp: true\n---\n# First\n::: panel stage=3\n::: box id=a stage=1\nA\n:::\n:::\n::: footer stage=4\nFooter\n:::\n\n---\n# Second\n'
  const {html,diagnostics}=render(source)
  assert.deepEqual(diagnostics,[])
  assert.match(html,/<section[^>]*data-source-slide="1"[^>]*data-source-end-line="14"/)
  assert.match(html,/<section[^>]*data-source-slide="2"[^>]*data-source-end-line="16"/)
  assert.match(html,/class="panel"[^>]*data-stage="3"/)
  assert.match(html,/class="layout-footer"[^>]*data-stage="4"/)
  assert.match(html,/data-stages="0,1,3,4"/)
})

test('shapes render as slide-positioned SVG frames with typed metadata',()=>{
  for(const shape of ['line','arrow','rect','ellipse']) {
    const {html,diagnostics}=render(`# Diagram\n::: shape id=shape shape=${shape} dx=125 dy=260 width=240 height=90 rotate=25 stroke=#7a005f stroke_width=3 fill=none stage=2\n:::`)
    assert.deepEqual(diagnostics,[])
    assert.match(html,/class="shape-frame editable-object"/)
    assert.match(html,/data-edit-kind="shape"/)
    assert.match(html,/transform:translate\(125px,260px\) rotate\(25deg\)/)
    assert.match(html,/vector-effect="non-scaling-stroke"/)
    assert.equal(options(html,'shape').shape,shape)
    assert.equal(options(html,'shape').rotate,25)
    assert.equal(options(html,'shape').stroke_width,3)
  }
})

test('invalid authoring values are diagnosed without injecting CSS or invalid shape markup',()=>{
  const {html,diagnostics}=render('::: box id=bad font_family="Arial;position:absolute" bold=perhaps stage=-1\nBad\n:::\n::: shape id=badshape shape=polygon\nUnexpected body\n:::')
  assert.ok(diagnostics.some(d=>d.code==='invalid-option'))
  assert.ok(diagnostics.some(d=>d.code==='shape-content'))
  assert.doesNotMatch(html,/font-family:Arial;position/)
  assert.doesNotMatch(html,/data-stage="-1"/)
})

test('text and figures rotate about the translated frame',()=>{
  const {html,diagnostics}=render('::: box id=label rotate=-12 dx=40 dy=80 width=200\nTurned\n:::\n::: caption id=note rotate=0\nStill upright\n:::\n::: figure id=photo rotate=33 width=120 dx=10 dy=20\n![photo](test/fixtures/square.svg)\n:::')
  assert.deepEqual(diagnostics,[])
  assert.match(html,/data-edit-id="label"[^>]*style="[^"]*transform:translate\(40px,80px\) rotate\(-12deg\)/)
  assert.match(html,/data-edit-id="note"[^>]*style="[^"]*transform:translate\(0px,0px\)"/)
  assert.match(html,/data-edit-id="photo"[^>]*style="[^"]*transform:translate\(10px,20px\) rotate\(33deg\)/)
  assert.equal(options(html,'label').rotate,-12)
  assert.equal(options(html,'photo').rotate,33)
})

test('inserted text can be slide-positioned while normal text remains in flow',()=>{
  const {html,diagnostics}=render('::: box id=absolute position=absolute dx=480 dy=280 width=360\nInserted text.\n:::\n::: box id=flow\nFlow text.\n:::')
  assert.deepEqual(diagnostics,[])
  assert.equal(options(html,'absolute').position,'absolute')
  assert.equal(options(html,'flow').position,undefined)
  assert.match(html,/data-edit-id="absolute"[^>]*style="[^"]*position:absolute;left:0;top:0/)
})

test('shape defaults identify the shape type, and invalid stage values are excluded from slide stages',()=>{
  const {html,diagnostics}=render('::: shape id=default\n:::\n::: box id=invalid stage=100\nText\n:::')
  assert.ok(diagnostics.some(d=>d.code==='invalid-option'))
  assert.equal(options(html,'default').shape,'rect')
  assert.match(html,/data-stages="0"/)
})


test('font names containing numeric tokens are quoted as CSS family strings',()=>{
 const {html,diagnostics}=render('::: box id=numeric font_family="DIN 2014, serif"\nFont sample\n:::')
 assert.deepEqual(diagnostics,[])
 assert.match(html,/font-family:&quot;DIN 2014&quot;, serif/)
 assert.equal(options(html,'numeric').font_family,'DIN 2014, serif')
})

test('absolute figures inherit their original panel reveal stage after hoisting',()=>{
 const {html,diagnostics}=render(':::: panel stage=3\n::: figure id=pic position=absolute width=200\n![](test/fixtures/wide.svg)\n:::\n::::\n')
 assert.deepEqual(diagnostics,[])
 assert.match(html,/data-edit-id="pic"[^>]*data-stage="3"/)
})
