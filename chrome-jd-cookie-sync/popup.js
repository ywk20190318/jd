const stateEl=document.getElementById("state"),detailEl=document.getElementById("detail"),timeEl=document.getElementById("time");
async function refresh(){
 const data=await chrome.storage.local.get("status"),s=data.status;
 if(!s){stateEl.textContent="等待同步";detailEl.textContent="打开已登录京东页面，扩展会自动读取 Cookie 并同步到所选面板。";timeEl.textContent="";return;}
 stateEl.textContent=s.status||"状态未知";detailEl.textContent=s.detail||"";timeEl.textContent=s.time?"更新时间："+new Date(s.time).toLocaleString():"";
}
document.getElementById("sync").addEventListener("click",async()=>{
 stateEl.textContent="正在查找当前窗口的京东页面…";
 try{
  const tabs=await chrome.tabs.query({url:["https://*.jd.com/*"]}),incognito=Boolean(chrome.extension.inIncognitoContext);
  const candidates=tabs.filter(t=>Boolean(t.incognito)===incognito).sort((a,b)=>Number(Boolean(b.active))-Number(Boolean(a.active))||Number(b.lastAccessed||0)-Number(a.lastAccessed||0));
  if(!candidates.length){stateEl.textContent="未找到京东页面";detailEl.textContent=incognito?"请先在当前无痕窗口打开并登录京东。":"请先打开并登录京东。";return;}
  detailEl.textContent="正在读取该窗口 Cookie…";
  await chrome.runtime.sendMessage({type:"JD_COOKIE_SYNC_NOW",tabId:candidates[0].id});
 }catch(e){stateEl.textContent="启动同步失败";detailEl.textContent=e?.message||String(e);}
});
document.getElementById("settings").addEventListener("click",()=>chrome.runtime.openOptionsPage());
chrome.storage.onChanged.addListener((c,a)=>{if(a==="local"&&c.status)void refresh();});void refresh();