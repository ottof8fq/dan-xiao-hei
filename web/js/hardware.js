// 舰桥终端的铭牌插图，以整数网格保留屏幕和键盘的像素边缘。
const terminal = `
<svg class="terminal" viewBox="0 0 72 50" shape-rendering="crispEdges" aria-hidden="true">
  <path fill="#17132d" d="M10 2H62V5H65V35H63V38L69 43V48H3V43L9 38V35H7V5H10Z"/>
  <path fill="#81729f" d="M11 3H61V5H63V34H61V36H11V34H9V5H11Z"/>
  <path fill="#d2c2e0" d="M11 3H61V5H11V34H9V5H11Z"/>
  <path fill="#524771" d="M61 5H63V34H61V36H11V34H61Z"/>
  <path fill="#282445" d="M12 6H60V32H12Z"/>
  <path fill="#10243c" d="M14 8H58V30H14Z"/>
  <path fill="#17435b" d="M14 10H58V12H14ZM14 16H58V17H14ZM14 22H58V23H14ZM14 28H58V30H14Z"/>
  <path fill="#346079" d="M14 8H36L19 30H14ZM39 8H44L27 30H22Z" opacity=".55"/>
  <path d="M23 13H26V15H29V17H32V21H29V23H26V25H23V22H26V20H29V18H26V16H23ZM34 22H46V25H34Z" fill="#91ffea"/>
  <path fill="#c1b4cf" d="M12 37H60L66 43H6Z"/>
  <path fill="#75628f" d="M5 43H67V46H5Z"/>
  <path fill="#49395f" d="M42 44H60V46H42ZM13 38H59V39H13ZM11 40H61V41H11ZM24 42H48V43H24Z"/>
  <path stroke="#beb0d5" stroke-dasharray="1 4" stroke-width="3" d="M15 39.5H57"/>
  <path fill="#fac080" d="M14 33H19V35H14ZM8 44H11V46H8Z"/>
  <path fill="#72ffe2" d="M53 33H58V35H53ZM13 44H16V46H13Z"/>
  <path fill="#ffe49f" d="M63 1H65V5H69V7H65V11H63V7H59V5H63Z"/>
</svg>`;

function meter(label, value, art, accent) {
  return `<div class="meter meter-pixel" style="--accent:${accent}">
    <img class="meter-art" src="${art}" alt="" aria-hidden="true">
    <strong>${value}</strong>
    <span>${label}</span>
  </div>`;
}

const gauges = [
  meter('核心温度', '41°C', 'art/meter-temp.png', '#ffb36f'),
  meter('散热效率', '88%', 'art/meter-cooling.png', '#75d9ff'),
  meter('舱壁供电', '稳定', 'art/meter-power.png', '#78efc3'),
].join('');

function coolingBay() {
  return `<div class="cooling-bay-wrap" role="img" aria-label="舰桥散热舱，像素风涡轮风扇、三根铜热管、金属散热鳍片和供电线束">
    <img class="cooling-bay" src="art/cooling-bay.png" alt="" aria-hidden="true">
    <span class="cooling-rotor" aria-hidden="true"><img src="art/rotor.png" alt=""></span>
    <span class="cooling-led cooling-led-a"></span>
    <span class="cooling-led cooling-led-b"></span>
    <span class="cooling-led cooling-led-c"></span>
  </div>`;
}

export function renderAbout(content) {
  content.innerHTML = `
    <div class="about-layout">
      <div class="about-hero">${terminal}<h1>飞行器嵌入式系统</h1></div>
      <div class="about-content">
        <h2 class="section-label">设备信息</h2>
        <div class="device-name"><div><small>蟠桃工业</small><h3>PT-7「舰桥」终端</h3></div><span>PT-07</span></div>
        <div class="spec-grid">
          <div><small>处理核心</small><b>P7</b></div>
          <div><small>运行内存</small><b>64GB</b></div>
          <div><small>存储容量</small><b>2TB</b></div>
          <div><small>星网通讯</small><b>双频收发模块</b></div>
          <div><small>散热系统</small><b>三铜管</b></div>
          <div><small>设备序列号</small><b>PT7X-2387-QK04</b></div>
        </div>
        <div class="health">
          <h2 class="section-label">系统状态</h2>
          <div class="health-row">${gauges}</div>
          ${coolingBay()}
        </div>
        <footer>白标认证 议会通讯署 №2387-0419<br>© 2333–2387 蟠桃工业</footer>
      </div>
    </div>`;
}
