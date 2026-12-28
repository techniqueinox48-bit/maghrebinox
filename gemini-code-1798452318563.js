async function startCam(){
  const st=$('scSt'),v=$('scVid');
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){
    if(st)st.textContent='Caméra non disponible sur ce navigateur — utilisez la saisie manuelle ou un lecteur code-barres.';
    return;
  }
  stopScan();
  try{
    _scStream=await navigator.mediaDevices.getUserMedia({
      video:{facingMode:{ideal:'environment'}},
      audio:false
    });
    if(v){
      v.setAttribute('playsinline','');
      v.srcObject=_scStream;
      await v.play();
    }
    const hasBD=('BarcodeDetector' in window);
    const det=hasBD?new BarcodeDetector({formats:['qr_code','code_128','code_39','ean_13','ean_8','upc_a','itf']}):null;
    const cv=!hasBD?document.createElement('canvas'):null;
    const ctx=cv?cv.getContext('2d',{willReadFrequently:true}):null;

    if(!hasBD && typeof jsQR!=='function'){
      if(st)st.innerHTML='Caméra active, mais <b>jsQR</b> n\'est pas chargé : saisissez le code manuellement.';
      return;
    }
    if(st)st.textContent=hasBD
      ?'Pointez la caméra vers le QR code ou le code-barres...'
      :'Mode Safari iOS (jsQR) : pointez la caméra vers le QR code...';

    const loop=async()=>{
      if(!_scStream||!v||v.readyState<2){_scRaf=requestAnimationFrame(loop);return;}
      try{
        let val='';
        if(det){
          const codes=await det.detect(v);
          if(codes&&codes.length&&codes[0].rawValue)val=codes[0].rawValue.trim();
        }else if(ctx&&v.videoWidth&&v.videoHeight){
          cv.width=v.videoWidth;
          cv.height=v.videoHeight;
          ctx.drawImage(v,0,0,cv.width,cv.height);
          const img=ctx.getImageData(0,0,cv.width,cv.height);
          const qr=jsQR(img.data,img.width,img.height,{inversionAttempts:'attemptBoth'});
          if(qr&&qr.data)val=String(qr.data).trim();
        }
        if(val){
          stopScan();
          if($('scCode'))$('scCode').value=val;
          if(st)st.innerHTML=`Code détecté : <b>${E(val)}</b>`;
          lookupScan(val);
          return;
        }
      }catch(e){}
      _scRaf=requestAnimationFrame(loop);
    };
    _scRaf=requestAnimationFrame(loop);
  }catch(e){
    if(st)st.textContent='Autorisation caméra refusée ou indisponible ('+String(e.message||e)+').';
  }
}