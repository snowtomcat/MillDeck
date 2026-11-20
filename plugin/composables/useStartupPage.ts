import { ref } from 'vue';
const key='dwccnc.openOnStartup.v1';
export const openOnStartup=ref(false);
try{openOnStartup.value=localStorage.getItem(key)==='true';}catch{/* Browser storage unavailable. */}
export function setOpenOnStartup(value:boolean){openOnStartup.value=value;try{localStorage.setItem(key,String(value));}catch{/* Session preference only. */}}
export function startupDestination(enabled:boolean,current:string,initial:string):string|null {
 if(!enabled)return null;
 const now=new URL(current),first=new URL(initial);
 if(now.origin!==first.origin||now.pathname!=='/'||first.pathname!=='/'||now.hash||first.hash)return null;
 return '/Plugins/DWCCNC'+now.search;
}
export function openStartupPage(){
 if(!openOnStartup.value)return;
 const initial=performance.getEntriesByType('navigation')[0]?.name??location.href;
 const target=startupDestination(true,location.href,initial);
 if(target)location.replace(target);
}
