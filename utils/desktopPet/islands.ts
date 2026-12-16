import {branchStops,nightStops} from './branchStops';

export const REGIONS = [
  { id: 'east',  name: '东岸 · 本地回环温泉乡', en: 'LOCALHOST COAST',  color: '#7DB5A4', ink: '#4C7A6D', tape: '#CFECE3', desc: '新手近郊 · 温泉、海角与跨海电车' },
  { id: 'west',  name: '西林 · 递归红叶山谷',   en: 'RECURSIVE WOODS',  color: '#E59B78', ink: '#A25F43', tape: '#FADCC8', desc: '山林人文 · 枫林、旧书阁与枯山水茶寮' },
  { id: 'north', name: '北境 · 冷启动云海极光', en: 'COLD-BOOT PEAKS',  color: '#88A9CF', ink: '#4A6A8F', tape: '#D6E5F7', desc: '高远秘境 · 云端鸟居、雪桥与极光营地' },
  { id: 'south', name: '南港 · 字符灯火夜市',   en: 'UTF-8 HARBOR',     color: '#E68B96', ink: '#A34F5B', tape: '#FADAE0', desc: '暮色烟火 · 提灯山街、月牙沙谷与夜景铁塔' },
];

export const LANDMARKS = [
  // 东岸
  { id: 'localhost_onsen', region: 'east',  name: '127.0.0.1 汤屋',     sub: '本地回环温泉', x: 644, y: 248, icon: 'onsen',      souvenir: '印着 200 OK 的桧木浴牌', coord: '127.0°E · 0.1°N' },
  { id: 'async_station',   region: 'east',  name: 'Async 晚霞电车站',   sub: '异步黄昏道口', x: 748, y: 320, icon: 'tram',       souvenir: 'await 站硬纸车票',       coord: '35.30°N · 139.5°E' },
  { id: 'cliff_404',       region: 'east',  name: '404 断崖灯塔',       sub: '蓝屏海角灯塔', x: 804, y: 210, icon: 'lighthouse', souvenir: '「此路不通」海风贝壳',   coord: '40.4°N · 0.0°E' },
  // 西林
  { id: 'binary_maple',    region: 'west',  name: '二叉树枫林',         sub: '递归红叶栈道', x: 186, y: 266, icon: 'maple',      souvenir: '完全对称的二分枫叶',     coord: 'O(log n) · 秋谷' },
  { id: 'cache_bookshop',  region: 'west',  name: '旧缓存书阁',         sub: 'Cache 藏书屋', x: 270, y: 336, icon: 'book',       souvenir: '压平的褪色银杏书签',     coord: 'LRU-08 · 古书町' },
  { id: 'gc_teahouse',     region: 'west',  name: 'GC 落叶茶寮',        sub: '回收站枯山水', x: 132, y: 364, icon: 'tea',        souvenir: '抹茶色陶瓷小茶托',       coord: '0x00 · 静庭' },
  // 北境
  { id: 'cdn_torii',       region: 'north', name: 'CDN 晴空鸟居',       sub: '云端节点栈道', x: 374, y: 152, icon: 'torii',      souvenir: '晴空节点朱红风铃',       coord: 'Edge-01 · 云阶' },
  { id: 'sleep_aurora',    region: 'north', name: 'Sleep Mode 极光营',  sub: '休眠雪原营地', x: 522, y: 112, icon: 'tent',       souvenir: '装满极光碎屑的玻璃瓶',   coord: '64.1°N · Zzz Camp' },
  { id: 'git_bridge',      region: 'north', name: 'Git 分支雪桥',       sub: '双溪合并拱桥', x: 460, y: 204, icon: 'bridge',     souvenir: '刻着 merge 的雪松木牌',  coord: 'main ← feat' },
  // 南港
  { id: 'utf8_alley',      region: 'south', name: 'UTF-8 提灯街',       sub: '字符夜市阶梯', x: 472, y: 422, icon: 'lantern',    souvenir: '手绘朱漆迷你纸灯笼',     coord: 'U+2605 · 提灯坂' },
  { id: 'idb_oasis',       region: 'south', name: 'IndexedDB 月牙泉',   sub: '持久化沙漏谷', x: 344, y: 468, icon: 'oasis',      souvenir: '琥珀沙漏挂坠',           coord: 'v1.Store · 月牙池' },
  { id: 'ping_tower',      region: 'south', name: 'Ping 夜景铁塔',      sub: '像素观景塔',   x: 598, y: 454, icon: 'tower',      souvenir: '12ms 铁塔纪念铜币',      coord: 'TTL 64 · 港湾' },
  ...branchStops,
  ...nightStops,
];

// Each row pairs two prints by light and hue. Neither column changes the
// landmark numbers used by saved cards, achievements or the travel map.
const printPairs = [
  ['cdn_torii', 'binary_maple'],
  ['binary_maple', 'semaphore_reef'],
  ['utf8_alley', 'utf8_alley'],
  ['async_station', 'fifo_pier'],
  ['stack_mill', 'stack_mill'],
  ['teapot_418', 'teapot_418'],
  ['redirect_ferry', 'breakpoint_lift'],
  ['timezone_inn', 'timezone_inn'],
  ['cache_bookshop', 'debounce_bell'],
  ['coldboot_nursery', 'gc_teahouse'],
  ['gc_teahouse', 'recursive_glass'],
  ['slowlog_trail', 'slowlog_trail'],
  ['recursive_glass', 'redirect_ferry'],
  ['debounce_bell', 'rubber_duck'],
  ['rubber_duck', 'diff_ice'],
  ['fifo_pier', 'cliff_404'],
  ['overflow_weir', 'mutex_hammock'],
  ['localhost_onsen', 'udp_post'],
  ['diff_ice', 'coldboot_nursery'],
  ['cliff_404', 'git_bridge'],
  ['echo_grotto', 'ping_tower'],
  ['pixel_marsh', 'pixel_marsh'],
  ['sleep_aurora', 'async_station'],
  ['breakpoint_lift', 'overflow_weir'],
  ['mutex_hammock', 'null_garden'],
  ['bisect_dome', 'idb_oasis'],
  ['cron_laundry', 'cron_laundry'],
  ['semaphore_reef', 'sleep_aurora'],
  ['git_bridge', 'echo_grotto'],
  ['udp_post', 'cache_bookshop'],
  ['null_garden', 'cdn_torii'],
  ['ping_tower', 'bisect_dome'],
  ['idb_oasis', 'localhost_onsen'],
  ['last_commit', 'last_commit'],
];
const printColumn=(column:number)=>printPairs.map(pair=>LANDMARKS.findIndex(spot=>spot.id===pair[column]));
export const postcardOrder=printColumn(0);
export const archiveOrder=printColumn(1);
export const printRank=({s,v}:{s:number;v:number})=>v ? archiveOrder.indexOf(s)*2+1 : postcardOrder.indexOf(s)*2;
