function sbHdr(extra={}){
  const h={'apikey':SB.key,'Content-Type':'application/json'};
  if(SB.key.startsWith('eyJ')) h['Authorization']='Bearer '+SB.key;
  return Object.assign(h,extra);
}