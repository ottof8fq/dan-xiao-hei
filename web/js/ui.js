// 所有服务器文案先转义，再进入模板。点状分隔符只在显示层清理，原消息仍完整存档。
export const clean = value => String(value ?? '').replace(/[\u00b7\u2022\u30fb]/g, ' ');
export const esc = value => clean(value).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// 16 格整数网格，所有笔画最终都由实心像素组成。
const pixelShapes={
  transfer:[[[1,5],[14,5],[10,1]],[[14,10],[1,10],[5,14]]],
  receipt:[[[3,14],[3,1],[12,1],[12,14],[10,12],[8,14],[6,12],[4,14]],[[5,4],[10,4]],[[5,7],[10,7]],[[5,10],[8,10]]],
  inbox:[[[1,3],[14,3],[14,12],[1,12],[1,3]],[[2,4],[7,9],[8,9],[13,4]]],
  remove:[[[4,2],[7,2],[8,3],[8,6],[7,7],[4,7],[3,6],[3,3],[4,2]],[[1,14],[1,11],[3,9],[8,9],[10,11],[10,14]],[[10,6],[15,6]]],
  search:[[[2,3],[3,2],[8,2],[10,4],[10,8],[8,10],[4,10],[2,8],[2,3]],[[9,9],[14,14]]],
  plus:[[[7,2],[7,13]],[[2,7],[13,7]]],
  close:[[[3,3],[12,12]],[[12,3],[3,12]]],
  back:[[[10,2],[4,8],[10,14]]],
  send:[[[2,2],[13,7],[2,13],[5,7],[2,2]],[[5,7],[13,7]]],
  smile:[[[4,1],[11,1],[14,4],[14,11],[11,14],[4,14],[1,11],[1,4],[4,1]],[[4,5],[4,6]],[[10,5],[10,6]],[[4,9],[6,11],[9,11],[11,9]]],
  chats:[[[3,2],[12,2],[12,3],[14,3],[14,10],[12,10],[12,11],[7,11],[4,14],[4,11],[3,11],[3,10],[1,10],[1,3],[3,3],[3,2]],[[4,5],[11,5]],[[4,8],[9,8]]],
  contacts:[[[3,1],[12,1],[12,2],[13,2],[13,13],[12,13],[12,14],[3,14],[3,1]],[[1,4],[4,4]],[[1,8],[4,8]],[[1,11],[4,11]],[[8,4],[9,4],[10,5],[10,6],[9,7],[8,7],[7,6],[7,5],[8,4]],[[6,11],[6,10],[7,9],[10,9],[11,10],[11,11]]],
  bell:[[[2,11],[4,9],[4,5],[6,3],[9,3],[11,5],[11,9],[13,11],[2,11]],[[7,1],[8,1]],[[6,13],[7,14],[8,14],[9,13]]],
  muted:[[[1,1],[14,14]],[[6,3],[9,3],[11,5],[11,8]],[[4,7],[4,9],[2,11],[9,11]],[[6,13],[7,14],[8,14],[9,13]]],
  group:[[[4,2],[7,2],[8,3],[8,5],[7,6],[4,6],[3,5],[3,3],[4,2]],[[10,2],[12,2],[13,3],[13,5],[12,6]],[[1,14],[1,11],[4,8],[7,8],[10,11],[10,14]],[[11,9],[14,11],[14,14]]],
  userPlus:[[[5,1],[7,1],[8,2],[8,5],[7,6],[5,6],[4,5],[4,2],[5,1]],[[1,14],[1,11],[4,8],[7,8],[10,11],[10,14]],[[12,3],[12,9]],[[9,6],[15,6]]],
  check:[[[2,7],[6,11],[14,3]]],
  arrow:[[[2,7],[13,7]],[[9,3],[13,7],[9,11]]],
  download:[[[7,1],[7,10]],[[3,6],[7,10],[11,6]],[[2,11],[2,14],[13,14],[13,11]]],
  retry:[[[13,5],[10,2],[5,2],[2,5],[2,10],[5,13],[10,13],[13,10]],[[13,1],[13,5],[9,5]]],
  moon:[[[8,1],[12,2],[9,3],[7,6],[7,9],[9,12],[12,13],[8,14],[4,12],[2,9],[2,6],[4,3],[8,1]]],
  sun:[[[6,6],[9,6],[10,7],[10,10],[9,11],[6,11],[5,10],[5,7],[6,6]],[[7,1],[7,4]],[[7,13],[7,15]],[[1,8],[4,8]],[[11,8],[14,8]],[[2,3],[4,5]],[[11,11],[13,13]],[[11,5],[13,3]],[[2,13],[4,11]]],
  picture:[[[1,2],[14,2],[14,13],[1,13],[1,2]],[[3,11],[6,7],[8,9],[10,6],[13,11]],[[4,5],[5,5]]],
  info:[[[4,1],[11,1],[14,4],[14,11],[11,14],[4,14],[1,11],[1,4],[4,1]],[[7,7],[7,11]],[[6,7],[7,7]],[[6,11],[9,11]],[[7,4],[7,4]]],
};
function pixelPath(lines){
  const points=new Set();
  for(const line of lines){
    for(let i=0;i<Math.max(1,line.length-1);i++){
      let [x,y]=line[i];const [endX,endY]=line[i+1]??line[i];
      const dx=Math.abs(endX-x),dy=-Math.abs(endY-y),sx=x<endX?1:-1,sy=y<endY?1:-1;
      let error=dx+dy;
      for(;;){
        points.add(x+','+y);if(x===endX&&y===endY)break;
        const twice=2*error;if(twice>=dy){error+=dy;x+=sx;}if(twice<=dx){error+=dx;y+=sy;}
      }
    }
  }
  return [...points].map(p=>'M'+p+'h1v1h-1Z').join('');
}
const pixelPaths=Object.fromEntries(Object.entries(pixelShapes).map(([name,lines])=>[name,pixelPath(lines)]));
export const icon=(name,size=20)=>'<svg class="pixel-icon" width="'+size+'" height="'+size+'" viewBox="0 0 16 16" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true"><path d="'+(pixelPaths[name]??pixelPaths.info)+'"/></svg>';
export function avatar(id, name, size='') {
  const kind = id==='assistant:me'?'assistant':id==='npc:daily-news'?'daily-news':id==='npc:zhou'?'captain':id==='npc:xiaoman'?'mechanic':id.startsWith('group:')?'group':({'npc:vic':'vic','npc:ella':'ella','npc:suman':'suman','player:me':'player'}[id]??'traveler');
  const extension = kind === 'daily-news' ? 'svg' : 'png';
  return `<span class="avatar ${size}" aria-hidden="true"><img src="art/avatar-${kind}.${extension}" alt=""></span>`;
}
export function notice(container, text) {
  let e=container.querySelector('.app-notice');
  if(!e){ e=document.createElement('div');e.className='app-notice';e.setAttribute('role','status');container.append(e); }
  e.textContent=clean(text); clearTimeout(e.timer);e.timer=setTimeout(()=>e.remove(),4500);
}
export const STICKERS = [{id:'wave',name:'招手'},{id:'happy',name:'开心'},{id:'love',name:'比心'},{id:'cry',name:'流泪'},{id:'coffee',name:'喝一杯'},{id:'sleep',name:'困了'}];
