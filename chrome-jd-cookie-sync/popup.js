const stateEl=document.getElementById("state");
const detailEl=document.getElementById("detail");
const timeEl=document.getElementById("time");

async function refresh(){
  const data=await chrome.storage.local.get("status");
  const current=data.status;
  if(!current){stateEl.textContent="等待同步";detailEl.textContent="打开已登录京东的页面，扩展会自动读取 Cookie 并上传到呆呆面板。";timeEl.textContent="";return;}
  stateEl.textContent=current.status||"状态未知";
  detailEl.textContent=current.detail||"";
  timeEl.textContent=current.time?"更新时间："+new Date(current.time).toLocaleString():"";
}
document.getElementById("sync").addEventListener("click",async()=>{
  stateEl.textContent="正在查找当前窗口的京东页面…";
  try{
    const tabs=await chrome.tabs.query({url:["https://*.jd.com/*"]});
    const incognito=Boolean(chrome.extension.inIncognitoContext);
    const candidates=tabs.filter(tab=>Boolean(tab.incognito)===incognito)
      .sort((a,b)=>Number(Boolean(b.active))-Number(Boolean(a.active))||Number(b.lastAccessed||0)-Number(a.lastAccessed||0));
    if(!candidates.length){
      stateEl.textContent="未找到京东页面";
      detailEl.textContent=incognito?"请先在当前无痕窗口打开并登录京东。":"请先在当前普通窗口打开并登录京东。";
      return;
    }
    stateEl.textContent="已找到京东页面";
    detailEl.textContent="正在读取该窗口的 Cookie…";
    await chrome.runtime.sendMessage({type:"JD_COOKIE_SYNC_NOW",tabId:candidates[0].id});
  }catch(error){
    stateEl.textContent="启动同步失败";
    detailEl.textContent=error?.message||String(error);
  }
});
document.getElementById("settings").addEventListener("click",()=>chrome.runtime.openOptionsPage());
chrome.storage.onChanged.addListener((changes,area)=>{if(area==="local"&&changes.status)void refresh();});
void refresh();
