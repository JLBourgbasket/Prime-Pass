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
