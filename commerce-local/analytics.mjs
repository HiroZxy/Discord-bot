// Meta reports overlapping action aliases. Pick one representation, never sum aliases.
const actionValue=(actions,types)=>{for(const type of types){const entries=(actions||[]).filter(a=>a.action_type===type);if(entries.length)return entries.reduce((s,a)=>s+(Number(a.value)||0),0);}return 0;};
const ratio=(a,b,m=1)=>b>0?a/b*m:null;
export function deliveryMetrics(row={}){
 const n=key=>Number.isFinite(Number(row[key]))?Number(row[key]):0;
 const spend=n('spend'),impressions=n('impressions'),linkClicks=n('inline_link_clicks'),reach=n('reach');
 const views=key=>(row[key]||[]).reduce((s,a)=>s+(Number(a.value)||0),0);
 const video3s=actionValue(row.actions,['video_view']),video15s=views('video_15_sec_watched_actions'),video25=views('video_p25_watched_actions'),videoStarts=views('video_play_actions'),thruplays=views('video_thruplay_watched_actions');
 const resultRows=(row.results||[]).filter(r=>r.indicator),types=[...new Set(resultRows.map(r=>r.indicator))];
 let resultType=types.length===1?types[0]:null,results=types.length===1?resultRows.reduce((s,r)=>s+(r.values?.length?Number(r.values[0].value)||0:0),0):null;
 if(!types.length){resultType='actions:offsite_conversion.fb_pixel_purchase';results=actionValue(row.actions,['offsite_conversion.fb_pixel_purchase','omni_purchase','purchase']);}
 const addToCart=actionValue(row.actions,['offsite_conversion.fb_pixel_add_to_cart','omni_add_to_cart','add_to_cart']);
 return{spend,impressions,clicks:n('clicks'),linkClicks,reach,ctr:ratio(linkClicks,impressions,100),cpc:ratio(spend,linkClicks),cpm:ratio(spend,impressions,1000),frequency:ratio(impressions,reach),results,resultType,mixedResults:types.length>1,costPerResult:ratio(spend,results),addToCart,costPerAddToCart:ratio(spend,addToCart),videoStarts,video3s,video15s,video25,thruplays,hookRate:videoStarts>0||video3s>0?ratio(video3s,impressions,100):null,bodyRate:ratio(video15s,video3s,100),bodyRate25:ratio(video25,video3s,100),costThruplay:ratio(spend,thruplays)};
}
export function totalDelivery(rows){
 const sum=key=>rows.reduce((s,r)=>s+(r.metrics?.[key]??r[key]??0),0);const spend=sum('spend'),impressions=sum('impressions'),linkClicks=sum('linkClicks'),video3s=sum('video3s'),video15s=sum('video15s'),video25=sum('video25'),addToCart=sum('addToCart');const types=[...new Set(rows.map(r=>r.metrics||r).filter(m=>m.results>0).map(m=>m.resultType))];const mixedResults=types.length>1||rows.some(r=>(r.metrics||r).mixedResults),results=mixedResults?null:sum('results');
 return{spend,impressions,linkClicks,clicks:sum('clicks'),videoStarts:sum('videoStarts'),video3s,video15s,video25,thruplays:sum('thruplays'),cpc:ratio(spend,linkClicks),ctr:ratio(linkClicks,impressions,100),cpm:ratio(spend,impressions,1000),addToCart,costPerAddToCart:ratio(spend,addToCart),results,resultType:types[0]||'actions:offsite_conversion.fb_pixel_purchase',mixedResults,costPerResult:ratio(spend,results),hookRate:ratio(video3s,impressions,100),bodyRate:ratio(video15s,video3s,100),bodyRate25:ratio(video25,video3s,100)};
}
export function deliveryState(entity,now=new Date()){
 if(entity.status!=='ACTIVE')return entity.status;
 const time=+new Date(now);if(entity.startTime&&Date.parse(entity.startTime)>time)return 'SCHEDULED';if(entity.endTime&&Date.parse(entity.endTime)<=time)return 'FINISHED';return 'ACTIVE';
}
export function budgetSummary(campaigns,adsets,now=new Date()){
 let daily=0,lifetime=0,unknown=0;for(const c of campaigns.filter(c=>deliveryState(c,now)==='ACTIVE')){
 const children=adsets.filter(s=>s.campaignId===c.id&&s.shopId===c.shopId),active=children.filter(s=>deliveryState(s,now)==='ACTIVE');
 if(children.length&&!active.length)continue;
 if(c.dailyBudget>0)daily+=c.dailyBudget;else if(c.lifetimeBudget>0)lifetime+=c.lifetimeBudget;else{if(!active.length){unknown++;continue;}for(const a of active){if(a.dailyBudget>0)daily+=a.dailyBudget;else if(a.lifetimeBudget>0)lifetime+=a.lifetimeBudget;else unknown++;}}
 }return{daily,lifetime,unknown};
}
export function groupDays(data,granularity='day'){
 if(granularity==='day')return data;
 const map=new Map();for(const d of data){const date=new Date(d.date+'T12:00:00Z');date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);const key=date.toISOString().slice(0,10);const row=map.get(key)||{date:d.date,lastDate:d.date};row.lastDate=d.date;for(const[k,v]of Object.entries(d)){if(k!=='date'&&typeof v==='number')row[k]=(row[k]||0)+v;}map.set(key,row);}return[...map.values()];
}
export function safeCreativeUrl(value){try{const u=new URL(value);return u.protocol==='https:'&&['fbcdn.net','facebook.com','fbsbx.com'].some(domain=>u.hostname===domain||u.hostname.endsWith('.'+domain))?u.href:null;}catch{return null;}}

