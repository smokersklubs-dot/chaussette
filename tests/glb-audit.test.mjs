import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
function parseGLB(path) {
 const b=readFileSync(new URL(path,import.meta.url));
 assert.equal(b.toString('ascii',0,4),'glTF');assert.equal(b.readUInt32LE(4),2);
 assert.equal(b.readUInt32LE(8),b.length);
 const size=b.readUInt32LE(12); assert.equal(b.toString('ascii',16,20),'JSON');
 const j=JSON.parse(b.toString('utf8',20,20+size));const offset=20+size;
 assert.equal(b.toString('ascii',offset+4,offset+7),'BIN');
 const bin=b.readUInt32LE(offset);assert.equal(offset+8+bin,b.length);
 assert.ok(j.buffers[0].byteLength<=bin);
 for(const a of j.accessors ?? []) if(a.bufferView!==undefined) assert.ok(j.bufferViews[a.bufferView]);
 for(const v of j.bufferViews ?? []) assert.ok((v.byteOffset??0)+v.byteLength<=j.buffers[v.buffer].byteLength);
 for(const n of j.nodes ?? []) if(n.mesh!==undefined) assert.ok(j.meshes[n.mesh]);
 assert.ok(j.meshes.length>0);
 return j;
}

const product=JSON.parse(readFileSync(new URL('../products/cricket-bottle/product.json',import.meta.url)));
for(const f of [product.master.model,'bottle-master/export/SKLUBS_BOTTLE_MASTER.glb'])
 test('GLB : '+f,()=>{const j=parseGLB('../'+f);const names=j.nodes.map(n=>n.name);
 for(const name of [...Object.values(product.master.parts).flat(),product.master.handleNode,'PRINT_FRONT','PRINT_BACK','PRINT_WRAP_360']) assert.ok(names.includes(name),name);
 });
