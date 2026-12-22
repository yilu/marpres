import { shapeTypes } from './shapes.mjs'
// Shared typed options for authored fences and guarded editor mutations.
export const optionRanges={dx:[-10000,10000],dy:[-10000,10000],width:[1,10000],height:[1,10000],font:[1,400],rotate:[-360,360],stroke_width:[0.1,40],stage:[0,99],layer:[-99,99],letter_spacing:[-20,100],line_height:[0.5,5],space_before:[0,400],space_after:[0,400],caption_inset:[0,200],background_opacity:[0,100]}
const bools=new Set(['bold','italic','underline','strike','caption_rotate'])
// Outside anchors sit above or below the image; embedded anchors form a 3x3 grid inside it.
export const captionAnchors=['above-left','above-center','above-right','below-left','below-center','below-right',...['top','middle','bottom'].flatMap(row=>['left','center','right'].map(column=>`embed-${row}-${column}`))]
export const captionKeys=['caption_for','anchor','caption_width','caption_inset','caption_rotate']
export const textEnums={align:['left','center','right','justify'],caps:['none','upper','lower','title','small-caps'],valign:['top','center','bottom'],anchor:captionAnchors,caption_width:['match','hug','fixed']}
const textKeys=new Set(['font','font_family','bold','italic','underline','strike','color','align','letter_spacing','line_height','space_before','space_after','caps','highlight','valign','padding','background','background_opacity',...captionKeys])
const shapeKeys=new Set(['shape','stroke','stroke_width','fill'])
const rotatableKinds=new Set(['shape','figure','box','caption','ref'])
export const optionKeys=new Set([...Object.keys(optionRanges),...bools,'font_family','color','align','shape','stroke','fill','crop','position','caps','highlight','valign','padding','background',...captionKeys])
const paddingMax=200
const textKinds=new Set(['box','caption','ref'])
export function normalizeEditPatch(patch,kind) {
 if(!patch||typeof patch!=='object'||Array.isArray(patch))throw new Error('Invalid edit patch.')
 const out={}
 for(const [key,value] of Object.entries(patch)) {
  if(!optionKeys.has(key))throw new Error(`Unsupported edit option "${key}".`)
  if(kind&&textKeys.has(key)&&!textKinds.has(kind))throw new Error(`Unsupported ${key}: only supported for text blocks.`)
  if(kind&&key==='position'&&!textKinds.has(kind)&&kind!=='figure')throw new Error('Position is only supported for text and figures.')
  if(kind&&shapeKeys.has(key)&&kind!=='shape')throw new Error(`${key} is only supported for shapes.`)
  if(kind&&key==='rotate'&&!rotatableKinds.has(kind))throw new Error('rotate is only supported for text, figures, and shapes.')
  if(kind&&key==='crop'&&kind!=='figure')throw new Error('Crop is only supported for figures.')
  if(value===null){out[key]=null;continue}
  if(kind==='figure'&&key==='height')throw new Error('Figure height is derived from the visible crop aspect ratio. Resize using width.')
  if(Object.hasOwn(optionRanges,key)) {
   const [min,max]=optionRanges[key]
   if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max||(['stage','layer'].includes(key)&&!Number.isInteger(value)))throw new Error(`Invalid ${key}. Use ${key==='stage'?'an integer':'a finite number'} from ${min} to ${max}.`)
   out[key]=Number(value.toFixed(4))
  } else if(bools.has(key)) {
   if(typeof value!=='boolean')throw new Error(`Invalid ${key}. Use true or false.`)
   out[key]=value
  } else if(key==='crop') {
   if(!Array.isArray(value)||value.length!==4||value.some(v=>typeof v!=='number'||!Number.isFinite(v)))throw new Error('Invalid crop. Use four finite percentages.')
   const [l,t,w,h]=value
   if(l<0||t<0||w<=0||h<=0||l+w>100+1e-8||t+h>100+1e-8)throw new Error('Invalid crop. The rectangle must fit inside the image (0–100%).')
   const c=value.map(v=>Number(v.toFixed(4)))
   if(c[2]<=0||c[3]<=0||c[0]+c[2]>100||c[1]+c[3]>100)throw new Error('Invalid crop. The rounded rectangle must have positive size and fit inside the image (0–100%).')
   out[key]=c
  } else if(key==='padding') {
   const sides=typeof value==='number'?[value]:value
   if(!Array.isArray(sides)||![1,4].includes(sides.length)||sides.some(v=>typeof v!=='number'||!Number.isFinite(v)||v<0||v>paddingMax))throw new Error(`Invalid padding. Use one number or four numbers (top, right, bottom, left) from 0 to ${paddingMax}.`)
   const p=sides.map(v=>Number(v.toFixed(4)))
   out[key]=p.length===1||p.every(v=>v===p[0])?p[0]:p
  } else if(key==='font_family') {
   if(typeof value!=='string'||value.length>256||!value.trim())throw new Error('Invalid font family.')
   const family=value.replace(/["']/g,'').trim()
   if(!/^[\p{L}\p{N} _,-]+$/u.test(family)||family.split(',').some(v=>!v.trim()))throw new Error('Invalid font family. Use font names separated by commas.')
   out[key]=family
  } else if(key==='caption_for') {
   if(typeof value!=='string'||!/^[A-Za-z][\w-]*$/.test(value))throw new Error('Invalid caption_for. Use the id of a figure on the same slide.')
   out[key]=value
  } else if(['color','stroke','fill','highlight','background'].includes(key)) {
   if(['fill','highlight','background'].includes(key)&&value==='none'){out[key]=value;continue}
   if(typeof value!=='string'||!/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value))throw new Error(`Invalid ${key}. Use a hex colour.`)
   out[key]=(value.length===4?'#'+[...value.slice(1)].map(c=>c+c).join(''):value).toLowerCase()
  } else {
   const allowed=Object.hasOwn(textEnums,key)?textEnums[key]:key==='position'?['flow','absolute']:shapeTypes
   if(!allowed.includes(value))throw new Error(`Invalid ${key}: ${value}`)
   out[key]=value
  }
 }
 return out
}
export function readEditOptions(raw,kind) {
 const options={},errors=[]
 for(const [key,rawValue] of Object.entries(raw)) {
  if(!optionKeys.has(key))continue
  let value=rawValue
  if(Object.hasOwn(optionRanges,key))value=Number(rawValue)
  else if(bools.has(key))value=rawValue==='true'?true:rawValue==='false'?false:rawValue
  else if(key==='crop')value=String(rawValue).split(',').map(Number)
  else if(key==='padding')value=typeof rawValue==='number'||Array.isArray(rawValue)?rawValue:String(rawValue).split(',').map(v=>v.trim()===''?NaN:Number(v))
  try{Object.assign(options,normalizeEditPatch({[key]:value},kind))}catch(error){errors.push({key,message:error.message})}
 }
 return {options,errors}
}

// A text box background: a hex colour at an opacity from 0 (clear) to 100 (solid, the default).
export function backgroundCSS(colour,opacity=100) {
 if(!colour||colour==='none'||!opacity)return ''
 const [r,g,b]=[1,3,5].map(i=>Number.parseInt(colour.slice(i,i+2),16))
 return opacity>=100?colour:`rgba(${r},${g},${b},${Number((opacity/100).toFixed(4))})`
}

export function paddingCSS(value) {
 return (Array.isArray(value)?value:[value]).map(v=>`${v}px`).join(' ')
}

// Inline styles for an object's text options, shared by the renderer and the editor's instant preview.
export function textStyleCSS(saved) {
 const styles=[]
 if(saved.font)styles.push(`font-size:${saved.font}px`)
 if(saved.font_family)styles.push(`font-family:${fontFamilyCSS(saved.font_family)}`)
 if(saved.bold!=null)styles.push(`font-weight:${saved.bold?700:400}`)
 if(saved.italic!=null)styles.push(`font-style:${saved.italic?'italic':'normal'}`)
 if(saved.underline!=null||saved.strike!=null)styles.push(`text-decoration-line:${[saved.underline?'underline':'',saved.strike?'line-through':''].filter(Boolean).join(' ')||'none'}`)
 if(saved.color)styles.push(`color:${saved.color}`)
 if(saved.align)styles.push(`text-align:${saved.align}`)
 if(saved.letter_spacing!=null)styles.push(`letter-spacing:${saved.letter_spacing}px`)
 if(saved.line_height!=null)styles.push(`line-height:${saved.line_height}`)
 if(saved.caps)styles.push(saved.caps==='small-caps'?'text-transform:none;font-variant-caps:small-caps':`text-transform:${{none:'none',upper:'uppercase',lower:'lowercase',title:'capitalize'}[saved.caps]};font-variant-caps:normal`)
 if(saved.space_before!=null||saved.space_after!=null)styles.push(`--para-before:${saved.space_before??0}px;--para-after:${saved.space_after??0}px`)
 if(saved.highlight)styles.push(`--text-highlight:${saved.highlight==='none'?'transparent':saved.highlight}`)
 if(saved.valign)styles.push(`display:flex;flex-direction:column;justify-content:${{top:'flex-start',center:'center',bottom:'flex-end'}[saved.valign]}`)
 if(saved.padding!=null)styles.push(`padding:${paddingCSS(saved.padding)};box-sizing:border-box`)
 const background=backgroundCSS(saved.background,saved.background_opacity)
 if(background)styles.push(`background-color:${background}`)
 return styles
}

// Font families are strings in CSS, except its generic-family keywords.
export function fontFamilyCSS(stack) {
 const generic=new Set(['serif','sans-serif','monospace','cursive','fantasy','system-ui','ui-serif','ui-sans-serif','ui-monospace','ui-rounded','emoji','math','fangsong'])
 return stack.split(',').map(name=>name.trim()).map(name=>generic.has(name.toLowerCase())?name.toLowerCase():JSON.stringify(name)).join(', ')
}
