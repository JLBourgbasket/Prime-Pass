import {test} from 'node:test'
import assert from 'node:assert/strict'
import {MAX_LOGO_IMPORT_BYTES,validateLogoImport,prepareLogo} from '../src/lib/logo.ts'
test('logo import accepts 5 MB PNG/JPEG and rejects larger files before decoding',async()=>{
 for(const type of ['image/png','image/jpeg']){
  const atLimit=new Blob([new Uint8Array(MAX_LOGO_IMPORT_BYTES)],{type})
  assert.doesNotThrow(()=>validateLogoImport(atLimit,true))
  const tooLarge=new Blob([atLimit,'x'],{type})
  await assert.rejects(()=>prepareLogo(tooLarge,true),/dépasse 5 Mo/)
 }
 assert.throws(()=>validateLogoImport(new Blob(['svg'],{type:'image/svg+xml'}),true),/PNG ou JPG/)
 assert.throws(()=>validateLogoImport(new Blob(['webp'],{type:'image/webp'}),true),/PNG ou JPG/)
 assert.doesNotThrow(()=>validateLogoImport(new Blob(['webp'],{type:'image/webp'}),false))
})

test('a small unreadable logo fails before it can be attached to a request', async () => {
 const originalImage = globalThis.Image
 const originalCreateURL = URL.createObjectURL
 const originalRevokeURL = URL.revokeObjectURL
 let revoked
 try {
  URL.createObjectURL = () => 'blob:invalid-logo'
  URL.revokeObjectURL = url => { revoked = url }
  globalThis.Image = class {
   set src(url) { queueMicrotask(() => this.onerror()) }
  }
  await assert.rejects(() => prepareLogo(new Blob(['invalid'], {type:'image/png'}), true), /ne peut pas être lue/)
  assert.equal(revoked, 'blob:invalid-logo')
 } finally {
  globalThis.Image = originalImage
  URL.createObjectURL = originalCreateURL
  URL.revokeObjectURL = originalRevokeURL
 }
})
