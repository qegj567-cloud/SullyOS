const embedded=()=>parent!==window && new URLSearchParams(location.search).get('embed')==='desktop-pet';

export function studioSignal(action,format){
  if(embedded())parent.postMessage({type:'vector_pet_feedback',action,format},location.origin);
}

export function portraitFailed(){
  if(embedded())parent.postMessage({type:'vector_pet_portrait_failed'},location.origin);
}

// The standalone editor downloads directly. Inside SullyOS only the host
// has access to Capacitor and knows whether the share sheet was cancelled.
export async function exportStudioFile(kind,blob,fileName){
  if(!embedded()){
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download=fileName;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    return 'downloaded';
  }
  const {port1,port2}=new MessageChannel();
  let timeout;
  try{
    return await new Promise((resolve,reject)=>{
      // Only time out the handshake. Choosing a share target can take a while.
      timeout=setTimeout(()=>reject(Error('未能连接分享面板，请重新打开造型室')),10000);
      port1.onmessage=({data})=>{
        clearTimeout(timeout);
        if(data==='accepted')return;
        if(['shared','downloaded','cancelled'].includes(data))resolve(data);
        else reject(Error('导出失败，请重试'));
      };
      parent.postMessage({type:'vector_pet_export',kind,blob,fileName},location.origin,[port2]);
    });
  }finally{clearTimeout(timeout);port1.close();}
}
