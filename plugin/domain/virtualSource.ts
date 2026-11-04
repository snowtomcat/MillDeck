// Sparse indexing and bounded reads: never decode the whole program into a string.
export const SOURCE_CHUNK = 256 * 1024;
export const MAX_SOURCE_LINE = 64 * 1024;
export async function openVirtualSource(blob: Blob, signal?: AbortSignal) {
  const checkpoints = [{ line: 1, offset: 0 }];
  let count = 1, start = 0, previousCR = false, lastBreak = false;
  const check = () => { if(signal?.aborted) throw new Error("Source indexing cancelled"); };
  for(let base=0;base<blob.size;base+=SOURCE_CHUNK) {
    check(); const bytes=new Uint8Array(await blob.slice(base,base+SOURCE_CHUNK).arrayBuffer());
    for(let i=0;i<bytes.length;i++) {
      const byte=bytes[i], offset=base+i;
      if(byte===0) throw new Error("Binary/UTF-16 source is not supported");
      if(previousCR && byte===10) { start=offset+1; if(checkpoints.at(-1)?.line===count) checkpoints[checkpoints.length-1].offset=start; previousCR=false;lastBreak=true;continue; }
      previousCR=byte===13;
      if(byte===10 || byte===13) { count++;start=offset+1;lastBreak=true;if((count-1)%256===0) checkpoints.push({line:count,offset:start}); }
      else {lastBreak=false;if(offset-start>MAX_SOURCE_LINE) throw new Error("A source line exceeds the 64 KiB display budget");}
    }
    if(checkpoints.length*16>8*1024*1024) throw new Error("Sparse source index exceeds its 8 MiB budget");
    await new Promise<void>(resolve=>setTimeout(resolve,0));
  }
  check(); if(lastBreak && count>1)count--;
  const decoder=new TextDecoder("utf-8",{fatal:true});
  async function rows(first:number,length:number) {
    check(); first=Math.max(1,Math.min(count,Math.floor(first)));length=Math.max(0,Math.min(160,Math.floor(length)));
    const point=checkpoints[Math.min(checkpoints.length-1,Math.floor((first-1)/256))];
    let line=point.line, offset=point.offset, carry=new Uint8Array(0), cr=false;
    const result:Array<{number:number;text:string;offset:number}>=[];let lineStart=offset;
    for(let base=offset;base<blob.size && result.length<length;base+=SOURCE_CHUNK) {
      check();const bytes=new Uint8Array(await blob.slice(base,base+SOURCE_CHUNK).arrayBuffer());let begin=0;
      for(let i=0;i<bytes.length;i++) {
        if(cr && bytes[i]===10){begin=i+1;lineStart=base+i+1;cr=false;continue;}cr=false;
        if(bytes[i]===10 || bytes[i]===13){
          if(line>=first){const part=new Uint8Array(carry.length+i-begin);part.set(carry);part.set(bytes.subarray(begin,i),carry.length);result.push({number:line,text:decoder.decode(part),offset:lineStart});}
          carry=new Uint8Array(0);line++;cr=bytes[i]===13;begin=i+1;lineStart=base+i+1;if(result.length>=length)break;
        }
      }
      if(result.length<length){const part=new Uint8Array(carry.length+bytes.length-begin);if(part.length>MAX_SOURCE_LINE+1)throw new Error("Source line exceeds display budget");part.set(carry);part.set(bytes.subarray(begin),carry.length);carry=part;}
    }
    if(result.length<length && line<=count && line>=first)result.push({number:line,text:decoder.decode(carry),offset:lineStart});
    check();return result;
  }
  async function lineAt(offset:number) {
    if(!Number.isSafeInteger(offset)||offset<0||offset>blob.size)return null;
    let lo=0,hi=checkpoints.length;while(lo+1<hi){const mid=(lo+hi)>>>1;if(checkpoints[mid].offset<=offset)lo=mid;else hi=mid;}
    const point=checkpoints[lo];let line=point.line,cr=false;
    for(let base=point.offset;base<offset;base+=SOURCE_CHUNK){check();const bytes=new Uint8Array(await blob.slice(base,Math.min(offset,base+SOURCE_CHUNK)).arrayBuffer());for(const byte of bytes){if(byte===13)line++;else if(byte===10&&!cr)line++;cr=byte===13;}}
    if(cr && offset<blob.size && new Uint8Array(await blob.slice(offset,offset+1).arrayBuffer())[0]===10)line--;
    return Math.min(count,line);
  }
  return {size:blob.size,count,indexBytes:checkpoints.length*16,rows,lineAt};
}
export function virtualWindow(scrollTop:number,height:number,count:number,rowHeight=30) {
 const scale=Math.min(1,8000000/Math.max(1,count*rowHeight));
 const capacity=Math.min(160,Math.ceil(height/rowHeight)+24);
 const first=Math.max(0,Math.min(Math.max(0,count-capacity),Math.floor(scrollTop/(rowHeight*scale))-12)),end=Math.min(count,first+capacity);
 return {first,end,top:first*rowHeight*scale,bottom:Math.max(0,(count-end)*rowHeight*scale)};
}
