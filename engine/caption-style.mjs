// Caption placement shared by the renderer and the editor's live preview.

// Whether a caption turns with its image: embedded captions do unless caption_rotate=false,
// outside captions stay upright unless caption_rotate=true.
export const captionRotates=saved=>saved.caption_rotate??(saved.anchor||'below-center').startsWith('embed-')

// Anchors are placed from the image centre in container units of the image width, so they
// follow resizing without measuring. The anchor box sits inside the image's rotated group, so a
// caption that turns with the image is placed in the image's own axes. An upright caption is
// turned back: embedded ones keep their anchor point on the image, outside ones clear the
// rotated bounding box.
export function captionAnchorCSS(saved,ratio,degrees) {
 const [where,...rest]=(saved.anchor||'below-center').split('-'),inset=saved.caption_inset??8,n=value=>Number(value.toFixed(4))
 const embedded=where==='embed',horizontal=rest.at(-1),vertical=embedded?rest[0]:where,rotates=captionRotates(saved)
 const mode=saved.caption_width||(embedded?'hug':'match'),fixed=mode==='fixed'&&saved.width
 const span=embedded?`calc(100cqw - ${2*inset}px)`:'100cqw'
 const width=fixed?`width:${saved.width}px`:mode==='hug'?`width:max-content;max-width:${span}`:`width:${span}`
 const shiftX={left:'0%',center:'-50%',right:'-100%'}[horizontal]
 const upright=rotates||!degrees?'':` rotate(${n(-degrees)}deg)`
 if(embedded) {
  const x={left:`calc(-50cqw + ${inset}px)`,center:'0px',right:`calc(50cqw - ${inset}px)`}[horizontal]
  const y={top:`calc(${n(-50/ratio)}cqw + ${inset}px)`,middle:'0px',bottom:`calc(${n(50/ratio)}cqw - ${inset}px)`}[vertical]
  return `${width};transform:translate(${x},${y})${upright} translate(${shiftX},${{top:'0%',middle:'-50%',bottom:'-100%'}[vertical]})`
 }
 if(rotates) {
  const x={left:'-50cqw',center:'0px',right:'50cqw'}[horizontal]
  const y=vertical==='below'?`calc(${n(50/ratio)}cqw + ${inset}px)`:`calc(${n(-50/ratio)}cqw - ${inset}px)`
  return `${width};transform:translate(${x},${y}) translate(${shiftX},${vertical==='below'?'0%':'-100%'})`
 }
 const angle=degrees*Math.PI/180,cos=Math.abs(Math.cos(angle)),sin=Math.abs(Math.sin(angle))
 const halfWidth=n((cos+sin/ratio)*50),halfHeight=n((sin+cos/ratio)*50)
 const x={left:`${-halfWidth}cqw`,center:'0px',right:`${halfWidth}cqw`}[horizontal]
 const y=vertical==='below'?`calc(${halfHeight}cqw + ${inset}px)`:`calc(${-halfHeight}cqw - ${inset}px)`
 return `${width};transform:rotate(${n(-degrees)}deg) translate(${x},${y}) translate(${shiftX},${vertical==='below'?'0%':'-100%'})`
}

// Styles on the caption text itself. mode is 'embed', 'outside' or 'track' (a panel's caption row).
// An embedded caption keeps a small margin so a background does not touch the words.
export function captionTextStyles(saved,mode) {
 const styles={}
 if(saved.padding==null)styles.padding=`${mode==='embed'?6:0}px`
 if(mode==='track') {
  if(saved.caption_width==='fixed'&&saved.width)Object.assign(styles,{width:`${saved.width}px`,'margin-inline':'auto'})
  else if(saved.caption_width==='hug')Object.assign(styles,{width:'fit-content','max-width':'100%','margin-inline':'auto'})
 } else if(!saved.align)styles['text-align']=(saved.anchor||'below-center').split('-').at(-1)
 return styles
}
