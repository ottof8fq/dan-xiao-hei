// 星图航行跟随游戏世界时钟，航行计划与探索状态按存档保存在本机。
export const GAME_EPOCH=Date.UTC(2387,2,14,8,0,0);
export const MINUTE=60000;
export const MINUTES_PER_HEX=24*60;
export const MAP_VERSION = 1;
export const MAP_RADIUS = 15;
export const DIRECTIONS = [[1,0],[1,-1],[0,-1],[-1,0],[-1,1],[0,1]];
export const keyOf = (q,r) => `${q},${r}`;
export const distance = (a,b) => Math.max(Math.abs(a.q-b.q),Math.abs(a.r-b.r),Math.abs((a.q+a.r)-(b.q+b.r)));
export function hash(q,r,salt=0) { let x=Math.imul(q+7919,374761393)^Math.imul(r+104729,668265263)^Math.imul(salt+17,1274126177); x=Math.imul(x^(x>>>13),1274126177); return ((x^(x>>>16))>>>0)/4294967296; }
const profiles = [
 ['海洋世界','水、藻类、海盐','穹顶港区可居住，外海需防风装备',18,1.02],
 ['森林世界','木纤维、药用植物、生物材料','适合长期居住，入境需生态检疫',22,.94],
 ['沙漠世界','硅晶、铜矿、太阳能','仅绿洲和恒温居住区适合定居',37,.83],
 ['冰封世界','水冰、氘、冷凝气体','需加热服，基地外不能长时间停留',-48,1.1],
 ['火山世界','钛矿、地热、耐热陶土','仅密封耐热基地可居住',76,1.25],
 ['气态巨行星','氦-3、氢、稀有气体','地表不可居住，可停靠轨道空间站',-112,2.4],
];
const names=['新港','琥珀站','星环城','灰烬带','远哨','青穹','雾汐','铜砂','白昼湾','薄荷环','赤曜','霜林','鲸落','微光原','玄石','静海','风铃','金穗','蓝烬','苔原','镜湖','逐日','雨湾','寒潮','暮星','珊瑚','长夜','云阶','流萤','归航'];
const positions=[[0,0],[2,-1],[-2,2],[3,0],[-3,1],[0,3],[1,-3],[6,0],[-6,3],[3,4],[-3,6],[1,-6],[-5,-2],[7,-5],[-8,2],[5,4],[-2,9],[0,-9],[-8,6],[9,-2],[-5,-5],[6,-9],[10,-6],[-10,5],[2,10],[-3,-8],[8,3],[-9,-1],[4,-12],[-12,8]];
// 每个坐标固定一个世界，地貌、气候和资料共用同一生态类型。
const biomes=[0,2,5,4,3,1,0,2,0,1,4,3,5,1,4,0,5,2,4,3,0,2,1,3,5,0,3,5,1,2];
const landmarks=[
 '退潮时，新港的浮桥把十二座海岛连在一起。','琥珀色的矿尘在双日落山后逐渐沉降，矿车才开始出站。',
 '三座环城沿云顶绕行，入夜能看见整圈灯火。','采矿艇穿过火山灰，给熔岩河两岸的工厂送去冷却剂。',
 '冰崖上的哨塔每隔六小时发出一次引航信号。','林冠间架着空中农场，雨季有成群的滑翔兽经过。',
 '浓雾散开后，浅滩上会露出一片蓝色的盐晶。','含铜沙丘不断迁移，矿工乘履带车追踪矿脉。',
 '镜面卫星将阳光反射到湾区，码头没有黑夜。','薄荷色的孢子沿赤道飘散，温室连成一圈。',
 '赤道上的裂谷常年发亮，炼炉直接利用地热。','结霜的晶柱高达百米，风吹过时像树林一样摇动。',
 '巨鲸形的风暴眼下方，采气船轮流下潜。','发光苔藓在夜里勾勒出整片河谷。',
 '黑色火山岩铺满高原，只有运矿列车经过。','环礁包围着深海观测站，水下声呐昼夜不停。',
 '高空气流掠过采集塔时，金属叶片会发出和声。','金色丘陵下方埋着一座太阳能蓄热城。',
 '蓝焰从地壳裂隙中喷出，工人通过地道换班。','冰原边缘有短暂的融雪季，科考营地随之北移。',
 '平静的海面映出双月，航标只在浪起时闪烁。','移动镜场沿着晨昏线行驶，为地下聚落供电。',
 '常年降雨滋养了高大的雨林，运输艇从树梢起降。','极地冷流冻结海面，热泉周围保留着小片开水域。',
 '紫色风带在黄昏汇合，轨道站在背风面接驳。','珊瑚礁生长在温暖的海底火山口周围。',
 '漫长的极夜里，居民沿着地热管网修建村落。','不同高度的云层间散布着阶梯式浮空平台。',
 '林地上空的萤群随季风迁徙，照亮山脊。','沙海里最后一座补给站用反光塔指引返航的船只。'
];
export function createMap() {
 const planets=names.map((name,i)=>{
  const [q,r]=positions[i], biome=biomes[i], p=profiles[biome];
  return {
   id:'planet-'+i, q,r,name,biome,seed:i+1,type:p[0],summary:landmarks[i],
   resources:p[1].split('、'),habitat:p[2],temperature:p[3]+Math.floor(hash(q,r,8)*12)-6,
   gravity:(p[4]+hash(q,r,2)*.12).toFixed(2),
   population:i===0?'186 万':i===4?'8,600':(2+hash(q,r,4)*84).toFixed(1)+' 万',
   industry:['海运与养殖','生态农业','矿物加工','冰层勘探','能源与冶炼','气体采集'][biome],
   risk:['低','中','高'][Math.floor(hash(q,r,9)*3)]
  };
 });
 const index=new Map(planets.map(p=>[keyOf(p.q,p.r),p])); const cells=[];
 for(let q=-MAP_RADIUS;q<=MAP_RADIUS;q++) for(let r=-MAP_RADIUS;r<=MAP_RADIUS;r++) {
  const radius=distance({q,r},{q:0,r:0});
  if(radius>MAP_RADIUS)continue;
  const planet=index.get(keyOf(q,r)),n=hash(q,r,3);
  let type='space';
  if(planet)type='planet';
  else if((q===-2&&r===-1)||(radius>4&&n<.035))type='blackhole';
  else if(n<.16||(q===2&&r===-2))type='nebula';
  else if(n<.26)type='asteroids';
  else if(n>.965)type='relay';
  cells.push({q,r,key:keyOf(q,r),type,planet,minutes:MINUTES_PER_HEX});
 }
 return {cells,planets,byKey:new Map(cells.map(c=>[c.key,c]))};
}
export function revealAround(map,state,range=3) {
 for(const cell of map.cells)if(distance(cell,state.position)<=range)state.revealed.add(cell.key);
}
export function createState(map,raw) {
 const cell=map.byKey.get(keyOf(raw?.position?.q,raw?.position?.r));
 const valid=raw?.version===MAP_VERSION&&cell&&cell.type!=='blackhole';
 const state={
  version:MAP_VERSION,
  position:valid?{q:cell.q,r:cell.r}:{q:0,r:0},
  elapsed:valid&&Number.isSafeInteger(raw.elapsed)?Math.max(0,raw.elapsed):0,
  flightMinutes:valid&&Number.isSafeInteger(raw.flightMinutes)?Math.max(0,raw.flightMinutes):valid&&Number.isSafeInteger(raw.elapsed)?Math.max(0,raw.elapsed):0,
  revealed:new Set(valid&&Array.isArray(raw.revealed)?raw.revealed.filter(k=>map.byKey.has(k)):[]),
  inTransit:null
 };
 if(valid&&raw.inTransit&&Number.isSafeInteger(raw.inTransit.departAt)&&
   Array.isArray(raw.inTransit.route)&&raw.inTransit.route.length>0&&raw.inTransit.route.length<=3){
  const route=raw.inTransit.route.map(c=>map.byKey.get(keyOf(c.q,c.r)));
  if(route.every((c,i)=>c&&Number.isSafeInteger(raw.inTransit.route[i].minutes)&&raw.inTransit.route[i].minutes>0)){
   const arrived=Math.max(0,raw.inTransit.arrived|0);
   if(arrived<route.length){
    const savedOrigin=raw.inTransit.origin&&map.byKey.get(keyOf(raw.inTransit.origin.q,raw.inTransit.origin.r));
    const origin=savedOrigin|| (arrived>0&&route[1]?map.byKey.get(keyOf(2*route[0].q-route[1].q,2*route[0].r-route[1].r)):cell);
    state.inTransit={departAt:raw.inTransit.departAt,arrived,origin:{q:origin.q,r:origin.r},route:route.map((c,i)=>({q:c.q,r:c.r,minutes:raw.inTransit.route[i].minutes}))};
   }
  }
 }
 revealAround(map,state);
 return state;
}
export function serializeState(state){return JSON.stringify({...state,revealed:[...state.revealed]});}

// 每个 6 小时窗口内随机刷新一次，天气窗口跟随当前存档的星历时间。
function weatherAt(minutes) {
 const window=Math.floor(minutes/360);
 const change=n=>360*n+210+Math.floor(hash(n,473)*150);
 return minutes<change(window)?{epoch:window,next:change(window)}:{epoch:window+1,next:change(window+1)};
}
export function beginTransit(state,path,departAt){
 if(state.inTransit)throw new Error('飞船正在航行');
 if(!Array.isArray(path)||path.length<1||path.length>3||!Number.isSafeInteger(departAt))throw new Error('航行计划无效');
 state.inTransit={departAt,arrived:0,origin:{q:state.position.q,r:state.position.r},route:path.map(c=>({q:c.q,r:c.r,minutes:c.minutes}))};
 return state.inTransit;
}
export function cancelTransit(state,now){
 const flight=state.inTransit;
 if(!flight)return false;
 if(Number.isFinite(now)){
  const segment=transitStatus(state,now);
  state.flightMinutes+=Math.floor(Math.max(0,Math.min(now,segment.segmentEnd)-segment.segmentStart)/MINUTE);
 }
 state.inTransit=null;
 return true;
}
export function transitStatus(state,now){
 const flight=state.inTransit;
 if(!flight)return null;
 const total=flight.route.reduce((n,c)=>n+c.minutes,0);
 const done=flight.route.slice(0,flight.arrived).reduce((n,c)=>n+c.minutes,0);
 const next=flight.route[flight.arrived];
 const segmentStart=flight.departAt+done*MINUTE;
 return {total,done,next,arrived:flight.arrived,origin:flight.origin,route:flight.route,segmentStart,segmentEnd:segmentStart+next.minutes*MINUTE,progress:Math.max(0,Math.min(1,(now-segmentStart)/(next.minutes*MINUTE))),remaining:Math.max(0,Math.ceil((flight.departAt+total*MINUTE-now)/MINUTE))};
}
export function updateTransit(map,state,now,storms=anomalies(map,state)){
 const flight=state.inTransit;
 if(!flight)return {arrived:0,blocked:null,complete:false};
 let arrived=0,blocked=null;
 while(state.inTransit){
  const status=transitStatus(state,now),cell=status.next&&map.byKey.get(keyOf(status.next.q,status.next.r));
  if(!cell||now<status.segmentEnd)break;
  state.revealed.add(cell.key);
  if(cell.type==='blackhole'||storms.has(cell.key)){blocked=cell;cancelTransit(state,status.segmentEnd);break;}
  state.position={q:cell.q,r:cell.r};
  state.flightMinutes+=status.next.minutes;
  flight.arrived++;arrived++;
  revealAround(map,state);
  if(flight.arrived>=flight.route.length)state.inTransit=null;
 }
 // 旧存档先兑现已完成的航段，再按原百分比换算剩余航程，避免飞船倒退。
 if(state.inTransit&&flight.route.slice(flight.arrived).some(c=>c.minutes!==MINUTES_PER_HEX)){
  const {progress,done}=transitStatus(state,now);
  flight.departAt=now-Math.round((done+progress*MINUTES_PER_HEX)*MINUTE);
  for(const c of flight.route.slice(flight.arrived))c.minutes=MINUTES_PER_HEX;
 }
 return {arrived,blocked,complete:!state.inTransit&&!blocked};
}
export function anomalies(map,state) {
 const {epoch}=weatherAt(state.elapsed);
 return new Set(map.cells.filter(c=>c.type!=='planet'&&c.type!=='blackhole'&&
   distance(c,{q:0,r:0})>2&&hash(c.q,c.r,80+epoch)<.045).map(c=>c.key));
}
export function routeTo(map,state,target) {
 const start=keyOf(state.position.q,state.position.r),goal=keyOf(target.q,target.r);
 if(start===goal)return [];
 const storms=anomalies(map,state),queue=[start],prev=new Map([[start,null]]);
 for(let i=0;i<queue.length;i++) {
  const cell=map.byKey.get(queue[i]);
  for(const [dq,dr] of DIRECTIONS){
   const k=keyOf(cell.q+dq,cell.r+dr),next=map.byKey.get(k);
   if(!next||prev.has(k))continue;
   // 不用隐藏地形规划路线，避免提前暴露未知格中的障碍。
   if(state.revealed.has(k)&&(next.type==='blackhole'||storms.has(k)))continue;
   prev.set(k,cell.key);
   if(k===goal){
    const path=[];
    for(let cursor=k;cursor!==start;cursor=prev.get(cursor))path.push(map.byKey.get(cursor));
    return path.reverse();
   }
   queue.push(k);
  }
 }
 return null;
}
export function formatMinutes(n){
 if(n<60)return `${n}分钟`;
 const days=Math.floor(n/1440),hours=Math.floor(n%1440/60),minutes=n%60;
 return [days&&days+'天',hours&&hours+'小时',minutes&&minutes+'分'].filter(Boolean).join(' ');
}
