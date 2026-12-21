import { api } from './api.js';
import { esc, icon, notice } from './ui.js';

const categories = [
  { id: 'all', name: '全部商品', mark: '▦' },
  { id: 'ship', name: '飞船部件', mark: '◇' },
  { id: 'salvage', name: '旧式零部件', mark: '▧' },
  { id: 'resource', name: '实体资源', mark: '◈' },
  { id: 'tool', name: '二手工具设备', mark: '⌁' },
];

// 临时前端样品，待集市交易接口落地后替换为服务端商品与店主资料。
const products = [
  { id:'ion-rotor', name:'离子推进环', category:'ship', kind:'推进系统', condition:'检修完成', price:2860, reference:3100, seller:'环港飞船拆解铺', rating:'4.9', trades:1284, planet:'新港 · 环港区', image:'rotor.png', hue:'teal', description:'从退役短途货船拆下，经环港工坊重新校准。适用于中小型民用飞船的推进组件。', specs:['兼容级别：民用 B 级','维护状态：通过点火测试','交付方式：环港自提'] },
  { id:'relay-core', name:'导航中继芯片', category:'ship', kind:'导航设备', condition:'库存新品', price:1740, reference:1900, seller:'北岸航电铺', rating:'4.8', trades:936, planet:'新港 · 北岸', image:'relay.png', hue:'blue', description:'常见型号的短距导航中继组件，适合替换老化的本地航线模块。', specs:['兼容级别：民用 A/B 级','维护状态：出厂封装','交付方式：星港货柜'] },
  { id:'coolant-pump', name:'冷却泵总成', category:'ship', kind:'舰船维护', condition:'九成新', price:3280, reference:3500, seller:'旧船坞零件社', rating:'4.7', trades:714, planet:'灰湾 · 三号船坞', image:'cooling-bay.png', hue:'amber', description:'含泵体、接头与两段备用管线，适合维修中型货船循环冷却系统。', specs:['规格：中型循环泵','维护状态：无渗漏记录','交付方式：船坞面交'] },
  { id:'servo-joint', name:'舵机联轴节', category:'salvage', kind:'回收零件', condition:'已拆检', price:680, reference:820, seller:'铜锚旧货仓', rating:'4.6', trades:503, planet:'灰湾 · 旧城区', image:'rotor.png', hue:'rust', description:'旧式舵机连接件，外壳有磨损，轴芯间隙在可用范围内。', specs:['型号：M-14 老式接口','维护状态：拆检合格','交付方式：旧城仓库'] },
  { id:'relay-casing', name:'中继器外壳', category:'salvage', kind:'旧式零件', condition:'轻微磕碰', price:390, reference:520, seller:'失物招领回收站', rating:'4.5', trades:388, planet:'新港 · 维修巷', image:'relay.png', hue:'blue', description:'有几处磕碰但卡扣齐全，可用作旧式通信设备的外壳替换件。', specs:['规格：手持中继器','维护状态：外观有损','交付方式：邮寄'] },
  { id:'valve-set', name:'黄铜阀门套组', category:'salvage', kind:'工业备件', condition:'未使用库存', price:920, reference:1050, seller:'铜锚旧货仓', rating:'4.6', trades:503, planet:'灰湾 · 旧城区', image:'cooling-bay.png', hue:'amber', description:'一组退库阀门，适配常见旧式管路，附带三枚替换垫圈。', specs:['接口：通用 12 毫米','维护状态：仓储品','交付方式：旧城仓库'] },
  { id:'ice-crystal', name:'冷凝冰晶原料', category:'resource', kind:'工业原料', condition:'密封保存', price:1460, reference:1580, seller:'白昼矿料合作社', rating:'5.0', trades:2110, planet:'寒汐 · 南极站', image:'cooling-bay.png', hue:'blue', description:'低温密封的工业冰晶原料，可用于冷却剂配制和设备维护。', specs:['批次：HX-28','净重：4.5 千克','交付方式：冷链货柜'] },
  { id:'copper-roll', name:'回收铜线卷', category:'resource', kind:'可用材料', condition:'分拣完成', price:740, reference:810, seller:'红尘废料交易所', rating:'4.8', trades:1055, planet:'赤岩 · 南城', image:'relay.png', hue:'rust', description:'已按线径分拣并盘卷的再生铜线，适合日常修理与线路替换。', specs:['总长：约 90 米','线径：三种混装','交付方式：南城货栈'] },
  { id:'silicate-brick', name:'耐热硅材板', category:'resource', kind:'建筑材料', condition:'边角完好', price:1190, reference:1320, seller:'拓荒者建材铺', rating:'4.7', trades:642, planet:'拓荒星 · 一号营地', image:'cooling-bay.png', hue:'teal', description:'耐热硅材切板，适用于简易隔热层与工作台面修补。', specs:['尺寸：60 × 40 厘米','数量：4 块','交付方式：营地领取'] },
  { id:'torque-wrench', name:'扭矩扳手', category:'tool', kind:'维修工具', condition:'使用痕迹', price:530, reference:650, seller:'林师傅二手工具', rating:'4.9', trades:782, planet:'新港 · 维修巷', image:'rotor.png', hue:'amber', description:'机械刻度清晰，回位正常。适合船坞和日常设备检修。', specs:['量程：8–60 牛米','维护状态：校准有效','附带：收纳盒'] },
  { id:'portable-welder', name:'便携点焊机', category:'tool', kind:'焊接设备', condition:'功能正常', price:2140, reference:2380, seller:'林师傅二手工具', rating:'4.9', trades:782, planet:'新港 · 维修巷', image:'relay.png', hue:'rust', description:'轻型便携点焊机，握把有正常使用痕迹，电池状态良好。', specs:['供电：标准 24V 电池','维护状态：试焊通过','附带：两组焊头'] },
  { id:'pressure-gauge', name:'数字压力表', category:'tool', kind:'测量设备', condition:'近全新', price:870, reference:990, seller:'灰湾工修器材', rating:'4.8', trades:419, planet:'灰湾 · 三号船坞', image:'cooling-bay.png', hue:'blue', description:'带背光读数的便携压力表，附常用转接头，适用于管路排查。', specs:['量程：0–2.5 MPa','维护状态：校准有效','附带：三枚转接头'] },
  { id:'mag-coil', name:'反应堆磁约束线圈', category:'ship', kind:'反应堆部件', condition:'台架测试通过', price:4620, reference:4980, seller:'星港核能备件铺', rating:'4.9', trades:627, planet:'新港 · 东环站', image:'relay.png', hue:'blue', description:'退役货艇拆检件，线圈绝缘层完整，可用于同规格反应堆维护。', specs:['适配：民用 C 级反应堆','检测：绝缘与通断合格','交付：东环站仓库'] },
  { id:'trim-nozzle', name:'姿态微调喷口', category:'ship', kind:'姿态控制', condition:'轻度使用', price:1380, reference:1520, seller:'零重力飞行器材', rating:'4.7', trades:354, planet:'高轨 · 第七码头', image:'rotor.png', hue:'teal', description:'小型冷气姿控喷口，拆下后完成密封测试，适合舱外姿态组件替换。', specs:['喷口：四向微推力','检测：无泄漏','交付：第七码头面交'] },
  { id:'cargo-latch', name:'折叠货舱锁扣', category:'ship', kind:'货舱结构件', condition:'库存新品', price:760, reference:850, seller:'拓荒船务供应点', rating:'4.8', trades:291, planet:'拓荒星 · 一号营地', image:'cooling-bay.png', hue:'amber', description:'轻型折叠舱门锁扣，带手动保险结构，适用于小型货舱和储物柜。', specs:['额定载荷：180 千克','含：锁扣与安装片','交付：营地领取'] },
  { id:'chrome-grille', name:'镀铬散热格栅', category:'salvage', kind:'回收散热件', condition:'表面有旧痕', price:410, reference:560, seller:'外环拆船铺', rating:'4.5', trades:219, planet:'灰湾 · 三号船坞', image:'cooling-bay.png', hue:'rust', description:'老式动力柜拆下的金属格栅，边框平直，清理后仍可继续使用。', specs:['规格：240 × 180 毫米','检查：固定耳完整','交付：三号船坞'] },
  { id:'fuel-valve-core', name:'老式燃料阀芯', category:'salvage', kind:'旧式燃料件', condition:'拆检待复装', price:330, reference:470, seller:'铜锚旧货仓', rating:'4.6', trades:503, planet:'灰湾 · 旧城区', image:'cooling-bay.png', hue:'amber', description:'旧型号燃料调节阀芯，拆开清洁并更换密封圈后可用于备用管路。', specs:['接口：老式 F-8','附带：密封圈一组','交付：旧城仓库'] },
  { id:'sensor-assembly', name:'回收传感器总成', category:'salvage', kind:'回收电子件', condition:'功能抽检合格', price:590, reference:730, seller:'失物招领回收站', rating:'4.5', trades:388, planet:'新港 · 维修巷', image:'relay.png', hue:'blue', description:'从旧式货运导航台回收的环境传感总成，接口无锈蚀，信号稳定。', specs:['传感：温度与振动','检测：连续运行 2 小时','交付：邮寄'] },
  { id:'fuel-capsule', name:'氘氚燃料胶囊', category:'resource', kind:'能源补给', condition:'封装完好', price:2380, reference:2590, seller:'白昼矿料合作社', rating:'5.0', trades:2110, planet:'寒汐 · 南极站', image:'cooling-bay.png', hue:'blue', description:'小型设备用标准燃料胶囊，低温箱封存，适合应急电源补给。', specs:['规格：便携发电单元','封装：双层安全壳','交付：冷链货柜'] },
  { id:'volcanic-fiber', name:'火山玻璃纤维卷', category:'resource', kind:'复合材料', condition:'干燥密封', price:980, reference:1120, seller:'赤岩复材行', rating:'4.7', trades:486, planet:'赤岩 · 南城', image:'relay.png', hue:'rust', description:'耐热玻璃纤维编织卷，可用于外壳隔热补强和设备线缆包覆。', specs:['长度：约 35 米','宽度：12 厘米','交付：南城货栈'] },
  { id:'algae-protein', name:'零重力藻蛋白块', category:'resource', kind:'生活补给', condition:'本周加工', price:260, reference:310, seller:'穹顶农场合作社', rating:'4.9', trades:1483, planet:'新港 · 生态穹顶', image:'cooling-bay.png', hue:'teal', description:'低重力藻类压制的耐储蛋白块，适合船员短期航行补给。', specs:['净重：12 块装','保存：常温 90 日','交付：生态穹顶货柜'] },
  { id:'insulated-socket', name:'绝缘棘轮套筒组', category:'tool', kind:'维修工具', condition:'少量使用', price:690, reference:820, seller:'林师傅二手工具', rating:'4.9', trades:782, planet:'新港 · 维修巷', image:'rotor.png', hue:'amber', description:'带绝缘手柄的棘轮套筒组，齿轮回位顺畅，适合舱内电气维护。', specs:['规格：6–18 毫米','绝缘：1,000 伏等级','附带：布质工具袋'] },
  { id:'seam-inspector', name:'轨道焊缝检测仪', category:'tool', kind:'检测设备', condition:'校准有效', price:1860, reference:2070, seller:'灰湾工修器材', rating:'4.8', trades:419, planet:'灰湾 · 三号船坞', image:'relay.png', hue:'blue', description:'便携式焊缝探伤仪，探头与显示单元连接稳定，可查看历史检测记录。', specs:['检测：裂纹与气孔','电池：约 6 小时','附带：探头与收纳箱'] },
  { id:'plasma-cutter', name:'微型等离子切割笔', category:'tool', kind:'切割工具', condition:'试切正常', price:1290, reference:1460, seller:'林师傅二手工具', rating:'4.9', trades:782, planet:'新港 · 维修巷', image:'rotor.png', hue:'rust', description:'适合薄板和小型支架修整的手持切割笔，附防护罩与备用喷嘴。', specs:['切割：薄金属板','供电：标准 24V 电池','附带：备用喷嘴两枚'] },
];

const pageSize = 3;

const credits = value => Number(value || 0).toLocaleString('zh-CN');

export function renderMarketplace(content) {
  content.innerHTML = `
    <section class="bazaar-shell">
      <aside class="bazaar-sidebar">
        <div class="bazaar-brand"><span class="bazaar-brand-glyph">✦</span><span><b>星际集市</b><small>OPEN TRADE NETWORK</small></span></div>
        <div class="bazaar-side-label">商品分类</div>
        <nav class="bazaar-categories" aria-label="商品分类"></nav>
      </aside>
      <main class="bazaar-main">
        <header class="bazaar-toolbar">
          <div><span class="bazaar-eyebrow">PORTSIDE EXCHANGE / LOCAL MARKET</span><h1>星际集市</h1></div>
          <label class="bazaar-search">${icon('search',18)}<input type="search" aria-label="搜索集市商品" placeholder="搜索商品、店铺或星球" autocomplete="off"><kbd>⌕</kbd></label>
          <button type="button" class="bazaar-filter-button" aria-label="清除筛选" title="清除筛选">${icon('retry',18)}</button>
        </header>
        <div class="bazaar-content">
          <section class="bazaar-results" aria-label="可购买的商品">
            <div class="bazaar-results-heading"><div><b class="bazaar-results-title">全部商品</b><small>来自各地商铺与个人卖家</small></div><span class="bazaar-results-count"></span></div>
            <div class="bazaar-product-grid"></div>
            <div class="bazaar-no-results" hidden>没有找到符合条件的商品</div>
          </section>
          <aside class="bazaar-inspector" aria-label="商品详情"></aside>
        </div>
        <footer class="bazaar-checkout">
          <div class="bazaar-wallet"><small>可用信用点</small><b class="bazaar-balance">读取中…</b><span class="bazaar-wallet-note">游戏账户余额</span></div>
          <div class="bazaar-offer-input"><label for="bazaar-offer-amount">对选中商品报价</label><div><input id="bazaar-offer-amount" type="number" min="1" step="10" inputmode="numeric"><span>CR</span></div><small class="bazaar-offer-hint">选择商品并输入报价</small></div>
          <button type="button" class="bazaar-send-offer" disabled>${icon('send',17)}发送报价</button>
        </footer>
        <div class="bazaar-toast" role="status" aria-live="polite"></div>
        <div class="bazaar-toast" role="status" aria-live="polite"></div>
      </main>
    </section>`;

  const shell = content.querySelector('.bazaar-shell');
  const categoriesBox = shell.querySelector('.bazaar-categories');
  const grid = shell.querySelector('.bazaar-product-grid');
  const inspector = shell.querySelector('.bazaar-inspector');
  const search = shell.querySelector('.bazaar-search input');
  const offerInput = shell.querySelector('#bazaar-offer-amount');
  const sendButton = shell.querySelector('.bazaar-send-offer');
  let category = 'all', page = 0, selectedId = products[0].id, balance = null, expanded = false, wheelLock = false;

  function listingCount(id) { return id === 'all' ? products.length : products.filter(item => item.category === id).length; }
  function visibleProducts() {
    const q = search.value.trim().toLocaleLowerCase();
    return products.filter(item => (category === 'all' || item.category === category) &&
      (!q || `${item.name} ${item.kind} ${item.seller} ${item.planet} ${item.condition}`.toLocaleLowerCase().includes(q)));
  }
  function drawCategories() {
    categoriesBox.innerHTML = categories.map(item => `<button type="button" class="bazaar-category ${category === item.id ? 'active' : ''}" data-category="${item.id}" aria-pressed="${category === item.id}"><i>${item.mark}</i><span>${esc(item.name)}</span><small>${listingCount(item.id)}</small></button>`).join('');
    categoriesBox.querySelectorAll('[data-category]').forEach(button => button.onclick = () => {
      category = button.dataset.category;
      page = 0;
      drawCategories(); drawProducts(); drawInspector();
      categoriesBox.querySelector(`[data-category="${category}"]`)?.focus({preventScroll:true});
    });
  }
  function drawProducts() {
    const rows = visibleProducts();
    const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
    page = Math.min(page, pageCount - 1);
    const pageRows = rows.slice(page * pageSize, (page + 1) * pageSize);
    if (!pageRows.some(item => item.id === selectedId)) selectedId = pageRows[0]?.id ?? null;
    grid.innerHTML = pageRows.map(item => `<button type="button" class="bazaar-product ${selectedId === item.id ? 'selected' : ''}" data-product="${item.id}" aria-pressed="${selectedId === item.id}">
      <span class="bazaar-product-art ${item.hue}"><img src="art/${item.image}" alt=""><i>${esc(item.kind)}</i><b>${String(products.indexOf(item) + 1).padStart(2,'0')}</b></span>
      <span class="bazaar-product-copy"><span class="bazaar-product-condition">${esc(item.condition)}</span><strong>${esc(item.name)}</strong><small>${esc(item.seller)}</small><span class="bazaar-product-price"><b>${credits(item.price)}</b><i>信用点</i></span></span>
      <span class="bazaar-product-mark">查看</span>
    </button>`).join('');
    shell.querySelector('.bazaar-results-count').textContent = `${rows.length} 件 · ${page + 1}/${pageCount} 组`;
    shell.querySelector('.bazaar-results-title').textContent = categories.find(item => item.id === category)?.name ?? '全部商品';
    shell.querySelector('.bazaar-results-heading small').textContent = rows.length ? '滚轮切换，每组显示 3 件' : '试试其他关键词或分类';
    shell.querySelector('.bazaar-no-results').hidden = rows.length > 0;
    grid.querySelectorAll('[data-product]').forEach(button => button.onclick = () => {
      selectedId = button.dataset.product; expanded = false; drawProducts(); drawInspector();
      updateOfferControls();
      grid.querySelector(`[data-product="${selectedId}"]`)?.focus({preventScroll:true});
    });
  }
  function drawInspector() {
    const item = products.find(row => row.id === selectedId);
    if (!item) { inspector.innerHTML = '<div class="bazaar-inspector-empty">选择一件商品<br>查看卖家与商品信息</div>'; return; }
    inspector.innerHTML = `<div class="bazaar-inspector-top"><span>商品信息</span><small>LISTING / ${String(products.indexOf(item)+1).padStart(3,'0')}</small></div>
      <div class="bazaar-seller"><span class="bazaar-seller-avatar">${esc(item.seller.slice(0,1))}</span><div><b>${esc(item.seller)}</b><small>店铺信誉 ${esc(item.rating)} <i>★★★★★</i></small></div></div>
      <div class="bazaar-trade-meta"><div><small>累计交易</small><b>${credits(item.trades)}<i> 笔</i></b></div><div><small>所在星球</small><b>${esc(item.planet)}</b></div></div>
      <div class="bazaar-detail-art ${item.hue}"><img src="art/${item.image}" alt="${esc(item.name)}"></div>
      <div class="bazaar-inspector-product"><small>${esc(item.kind)} · ${esc(item.condition)}</small><h2>${esc(item.name)}</h2><p>${esc(item.description)}</p></div>
      <div class="bazaar-price-reference"><span>商家参考价</span><b>${credits(item.reference)} <i>CR</i></b></div>
      ${expanded ? `<div class="bazaar-specs"><b>商品说明</b>${item.specs.map(line => `<span>${esc(line)}</span>`).join('')}</div>` : ''}
      <div class="bazaar-inspector-actions"><button type="button" class="bazaar-view-detail">${expanded ? '收起商品详情' : '查看商品详情'}${icon('arrow',15)}</button></div>`;
    inspector.querySelector('.bazaar-view-detail').onclick = () => { expanded = !expanded; drawInspector(); inspector.querySelector('.bazaar-view-detail')?.focus({preventScroll:true}); };
  }
  function updateOfferControls() {
    const item = products.find(row => row.id === selectedId);
    const amount = Number(offerInput.value);
    sendButton.disabled = balance === null || !item || !Number.isFinite(amount) || amount < 1 || amount > balance;
    shell.querySelector('.bazaar-offer-hint').textContent = item ? `当前商品：${item.name} · 参考价 ${credits(item.reference)} CR` : '先选择一件商品';
  }
  function toast(message) {
    const el = shell.querySelector('.bazaar-toast'); el.textContent = message; el.classList.add('show');
    clearTimeout(el.timer); el.timer = setTimeout(() => el.classList.remove('show'), 4200);
  }

  drawCategories(); drawProducts(); drawInspector();
  grid.addEventListener('wheel', event => {
    if (Math.abs(event.deltaY) < 8) return;
    event.preventDefault();
    if (wheelLock) return;
    wheelLock = true;
    setTimeout(() => { wheelLock = false; }, 240);
    const pageCount = Math.ceil(visibleProducts().length / pageSize);
    const next = Math.max(0, Math.min(pageCount - 1, page + (event.deltaY > 0 ? 1 : -1)));
    if (next === page) return;
    page = next;
    drawProducts(); drawInspector();
  }, { passive: false });
  search.oninput = () => { page = 0; drawProducts(); drawInspector(); };
  shell.querySelector('.bazaar-filter-button').onclick = () => {
    category = 'all'; page = 0; search.value = ''; drawCategories(); drawProducts(); drawInspector();
    shell.querySelector('.bazaar-filter-button').focus({preventScroll:true});
  };
  offerInput.oninput = updateOfferControls;
  sendButton.onclick = () => {
    const item = products.find(row => row.id === selectedId);
    if (!item || sendButton.disabled) return;
    toast(`对「${item.name}」的 ${credits(offerInput.value)} 信用点报价已在本地记录。正式交易接口尚未接入。`);
  };
  api('/state').then(state => {
    balance = Number(state.player?.balance ?? 0);
    shell.querySelector('.bazaar-balance').textContent = `${credits(balance)} CR`;
    shell.querySelector('.bazaar-wallet-note').textContent = `${esc(state.player?.name ?? '玩家')} · 实时游戏账户`;
    updateOfferControls();
  }).catch(() => {
    shell.querySelector('.bazaar-balance').textContent = '暂不可用';
    shell.querySelector('.bazaar-wallet-note').textContent = '游戏账户连接失败';
    updateOfferControls();
  });

  return { dispose() {} };
}
