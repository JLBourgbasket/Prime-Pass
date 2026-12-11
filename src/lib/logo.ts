export const MAX_LOGO_IMPORT_BYTES = 5_000_000
const MAX_SAVED_LOGO_BYTES = 240_000

export function validateLogoImport(file: Blob, publicOnly = false) {
  const types = publicOnly ? ['image/png','image/jpeg'] : ['image/png','image/jpeg','image/webp']
  if (!types.includes(file.type)) throw new Error(publicOnly ? 'Choisissez une image PNG ou JPG.' : 'Choisissez une image PNG, JPG ou WebP.')
  if (file.size > MAX_LOGO_IMPORT_BYTES) throw new Error('Le logo dépasse 5 Mo. Choisissez un fichier plus léger.')
}
function readDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve,reject) => {
    const reader=new FileReader()
    reader.onload=()=>resolve(String(reader.result))
    reader.onerror=()=>reject(new Error('Lecture de l’image impossible. Réessayez ou choisissez un fichier.'))
    reader.readAsDataURL(file)
  })
}
// Large originals are optimized locally, keeping the existing lightweight server format.
// PNGs stay PNG throughout: canvas preserves their alpha channel.
export async function prepareLogo(file: Blob, publicOnly = false): Promise<{dataUrl:string;optimized:boolean}> {
  validateLogoImport(file,publicOnly)
  const url=URL.createObjectURL(file)
  try {
    const img=await new Promise<HTMLImageElement>((resolve,reject)=>{
      const image=new Image()
      image.onload=()=>resolve(image)
      image.onerror=()=>reject(new Error('Cette image ne peut pas être lue. Choisissez un autre fichier JPG ou PNG.'))
      image.src=url
    })
    if(!img.naturalWidth||!img.naturalHeight)throw new Error('Dimensions du logo invalides.')
    if (file.size <= MAX_SAVED_LOGO_BYTES) return {dataUrl: await readDataUrl(file), optimized: false}
    let edge=Math.min(1200,Math.max(img.naturalWidth,img.naturalHeight))
    for(let i=0;i<9;i++){
      const scale=Math.min(1,edge/Math.max(img.naturalWidth,img.naturalHeight))
      const canvas=document.createElement('canvas')
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale))
      canvas.height=Math.max(1,Math.round(img.naturalHeight*scale))
      const ctx=canvas.getContext('2d')
      if(!ctx)throw new Error('L’optimisation de l’image est indisponible sur ce navigateur.')
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(img,0,0,canvas.width,canvas.height)
      const output=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,file.type,0.9))
      if(output&&output.size<=MAX_SAVED_LOGO_BYTES)return {dataUrl:await readDataUrl(output),optimized:true}
      edge=Math.max(1,Math.floor(edge*0.7))
    }
    throw new Error('Ce logo ne peut pas être optimisé. Choisissez une autre image.')
  } finally {URL.revokeObjectURL(url)}
}
