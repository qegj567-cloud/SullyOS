// Append after the original route: version 1 recipes store numeric indices.
export const branchStops = [
  {id:'fifo_pier', region:'east', name:'FIFO 回转寿司码头', sub:'排队上岸的寿司船', x:646, y:251, icon:'fifo_pier',
   souvenir:'先进先出的鲷鱼小碟', coord:'FIFO · 第一泊位'},
  {id:'udp_post', region:'east', name:'UDP 漂流瓶邮局', sub:'不保证抵达的海邮', x:740, y:316, icon:'udp_post',
   souvenir:'没有回执栏的玻璃瓶', coord:'Port 53 · 外海'},
  {id:'redirect_ferry', region:'east', name:'302 临时改道渡口', sub:'跟着箭头换岸', x:800, y:213, icon:'redirect_ferry',
   souvenir:'贴过两次的船票', coord:'302 → 西栈桥'},
  {id:'stack_mill', region:'west', name:'Stack 松饼磨坊', sub:'从顶上取一片', x:186, y:269, icon:'stack_mill',
   souvenir:'最上层的枫糖松饼', coord:'LIFO · 风车下'},
  {id:'recursive_glass', region:'west', name:'递归玻璃花房', sub:'门里还有一扇门', x:270, y:338, icon:'recursive_glass',
   souvenir:'装着小花房的种子匣', coord:'base case · 苗床'},
  {id:'null_garden', region:'west', name:'Null 空座花园', sub:'为谁留着的空秋千', x:134, y:361, icon:'null_garden',
   souvenir:'刻着空位的木座牌', coord:'∅ · 晚风口'},
  {id:'breakpoint_lift', region:'north', name:'断点缆车', sub:'停在半山的一节车厢', x:376, y:151, icon:'breakpoint_lift',
   souvenir:'红点检票钳', coord:'F5 · 半山'},
  {id:'diff_ice', region:'north', name:'Diff 冰芯站', sub:'把两年的雪放在一起', x:522, y:111, icon:'diff_ice',
   souvenir:'一红一绿两片冰层尺', coord:'−1 / +1 · 冰原'},
  {id:'bisect_dome', region:'north', name:'二分寻星台', sub:'每次只找半片夜空', x:459, y:201, icon:'bisect_dome',
   souvenir:'能对折的半幅星图', coord:'½ · 子午线'},
  {id:'teapot_418', region:'south', name:'418 茶壶咖啡馆', sub:'坚持只泡茶的咖啡馆', x:470, y:420, icon:'teapot_418',
   souvenir:'写着 418 的小茶壶', coord:'418 · 水沸街'},
  {id:'rubber_duck', region:'south', name:'小黄鸭问诊室', sub:'把问题讲给鸭听', x:345, y:465, icon:'rubber_duck',
   souvenir:'值夜班的橡皮鸭', coord:'Q → Q · 三号窗口'},
  {id:'cron_laundry', region:'south', name:'Cron 零点洗衣房', sub:'每天准点亮起的滚筒', x:597, y:451, icon:'cron_laundry',
   souvenir:'零点整的洗衣筹码', coord:'0 0 * * *'},
];

export const nightStops = [
  {id:'echo_grotto', region:'east', name:'Echo 回声海蚀洞', sub:'潮水替人答话', x:636, y:249, icon:'echo_grotto',
   souvenir:'有两声回响的螺壳', coord:'echo · 听潮壁'},
  {id:'semaphore_reef', region:'east', name:'信号量旗礁', sub:'一面旗放一条船', x:757, y:316, icon:'semaphore_reef',
   souvenir:'剪下的放行小旗', coord:'P / V · 窄水道'},
  {id:'overflow_weir', region:'east', name:'Overflow 满月堰', sub:'月亮漫过溢流口', x:806, y:209, icon:'overflow_weir',
   souvenir:'溢出杯沿的月牙量杯', coord:'MAX + 1 · 月湾'},
  {id:'debounce_bell', region:'west', name:'防抖风铃林', sub:'风停才响一次', x:186, y:268, icon:'debounce_bell',
   souvenir:'迟半拍的陶风铃', coord:'300ms · 晚风林'},
  {id:'slowlog_trail', region:'west', name:'慢日志蜗牛道', sub:'小路记下最慢一程', x:272, y:337, icon:'slowlog_trail',
   souvenir:'银色螺旋路签', coord:'slow.log · 苔径'},
  {id:'mutex_hammock', region:'west', name:'互斥吊床营地', sub:'一把钥匙一张床', x:134, y:362, icon:'mutex_hammock',
   souvenir:'只借一人的木钥匙', coord:'LOCK · 松间'},
  {id:'coldboot_nursery', region:'north', name:'冷启动育苗站', sub:'雪夜点亮第一盆苗', x:377, y:153, icon:'coldboot_nursery',
   souvenir:'握得暖的芽形炭石', coord:'BOOT · 雪线'},
  {id:'timezone_inn', region:'north', name:'双时区山驿', sub:'一扇门挂两只钟', x:516, y:114, icon:'timezone_inn',
   souvenir:'一快一慢的双面表', coord:'UTC ± · 山口'},
  {id:'pixel_marsh', region:'south', name:'像素萤火湿地', sub:'一格一格亮起的芦苇', x:469, y:420, icon:'pixel_marsh',
   souvenir:'透绿光的方孔叶签', coord:'8 × 8 · 苇荡'},
  {id:'last_commit', region:'south', name:'末次提交露天影院', sub:'只放最后留存的一帧', x:595, y:454, icon:'last_commit',
   souvenir:'印着片尾的半张胶片', coord:'HEAD · 夜场'},
];

export const sheetNames=['环岛线','支线','夜邮线'] as const;
export function travelSheet(id:string){
  if(nightStops.some(s=>s.id===id))return 2;
  return branchStops.some(s=>s.id===id)?1:0;
}
