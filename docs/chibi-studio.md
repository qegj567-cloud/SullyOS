# QQ捏人工坊（神经链接 · 手办柜）

## 随行桌宠与矢量造型室

长按伙伴打开[快捷衣柜](../components/desktopPet/PetCloset.tsx)。与造型室共用 [personalCloset.js](../public/like520/vector-studio/personalCloset.js) 的收藏和个人分类。搜索使用当前空间的名称与分类索引，列表按可见行加载贴图和预览。试穿不写角色，点「换上」后才走原有造型保存与桌宠更新。删除分类只解除归属，造型包导入时保留已有条目的本地归属。

### 「自己」的造型

在随行桌宠阵容里选「自己」，通过同一间造型室捏人或换装。[保存造型](../utils/desktopPet/saveLook.ts) 将自己的工程与缩略图写入当前空间的 `user_profile` 表、`me` 记录的 `chibiStudio.vectorPet`。保留个人档案里的 `chibiStudio.home3D` 和 `vrState.chibi`。角色继续使用各自的 `characters` 记录。更新后阵容、照顾页和悬浮舞台读取对应的新造型。

个人桌宠的表情工坊支持导出 GIF、动态 PNG 和透明立绘。点「加入我的表情」时，分片造型的动作和工程快照随个人表情保存，可从表情库再次导出。单独分享的表情包只带成品图片、表情名和组名。独立造型包仍从造型室导出。档案迁移和媒体补图见[用户空间](./user-spaces.md)。

### 添加素材与分享素材包

[导入面板](../public/like520/vector-studio/artworkImport.js)复用当前人体模板、单件贴图校验与挂点。按文件名预选部位，可逐层修改。模板和预览共用 472 方形画布，导入时折回头部或衣物局部坐标。单套至多 16 张，原图合计 48 MiB，转换后图像字符串合计 8 MiB。失败或取消不写半套，成功只占一次撤销。

[套装](../public/like520/vector-studio/artworkSets.js)沿用各作品的 `artwork[key].items` 和 `figure.edits`，按可选的 `setId`、`setName` 和 `setIndex` 聚合。发片同槽叠加用 `layered`，选中单件恢复单层。部件删除时从剩余部件重新计算整套。旧版能按单件读取，缺少多层显示和套装信息。图片沿用原来的媒体备份和补图路径，不新增存储表。退出前仍需保存作品。

[安卓悬浮窗](../public/like520/vector-studio/petRuntime.js)在交接造型时复用造型室的 `artworkLayers`，按原顺序传递同槽选中的整组发片，重新定位选中项。分组只在当前部位内有效，交接时使用临时编号和占位名称，省去其它套装及文件名。序列化后超过 `2 * 1024 * 1024` 个 UTF-16 码元时沿用 PNG 动作帧。表情工坊单独导出每个分片时，随片带上它引用的描边、滤镜和遮罩。

01、02 的[动作骨架](../public/like520/vector-studio/motions/rig.js)在挂载时将单独导入的袖子按身体中线分给左右手臂。两袖共用一张图时只保留一份图像，单侧袖子跟随所在侧。切换到圆手动作时与内置袖子一起隐藏，动作结束后恢复。整张上衣仍跟随躯干，原作品不切图。

[分享](../public/like520/vector-studio/artworkSharing.js)仅用用户选择的素材生成 `sully-studio-artwork` v1 JSON，不附赠整份作品、角色信息、衣柜或内部编号。按单件或整组分享，导入时重新校验部位、图像和坐标，创建新的本地编号。内嵌造型室通过 PetStudio 的系统分享入口导出。兼容旧造型时，跳过已下架的发片和制服及其专有附属层，保留其余部位。仅含失效分件的收藏不会阻塞整包导入，不主动清除用户原始记录。

### 素体与旧作品

01、02 共用新版脸部曲线及鼻子、嘴巴的高度。新版眉眼组在头部坐标中整体上移 2 个单位，大小和间距不变，圆耳、尖耳、羽翼耳沿用本地款。长翼耳在 `figure.ears` 中用 `longWing` 表示。发型仍按前发、耳发、头顶、发尾、呆毛保存。新版内置发片按画稿对位。在 472 像素画布上，发尾和呆毛下移 12 像素。头顶发片的顶部也下移 12 像素，下缘收在脸后，避免沿下巴露出发色。十款兽耳类头饰及副本跟随头顶下移，素体耳朵和普通头饰位置不变。五款角和两款羊耳直接按当前头型定位，无需再次下移。它们与流光鱼尾（`cloth-300` 至 `cloth-307`）在 `animalParts.js` 里定义，桌宠按 `vectorAssets.js` 的 `animalIds` 加载。垂绒羊耳用衣服层置于耳发之后，横绒羊耳用前景层。鱼尾弯曲时腰部锚点固定，02 按躯干比例缩小。「背饰」中衣背装饰、翅膀和尾巴只按款式筛选，仍按 `back` 槽位保存和叠加。发型搭配卡只展示发型和脸部轮廓。按发片变换后的最低点分常规、中长、超长三档取景，同档的头部大小和位置一致。新作品默认渐变强度为 75%，旧版 v18 未手动调整时在造型室内外都保留 35%。自绘图层保留原坐标。14 款发尾共 15 片带有随轮廓变形的 `hairTone`。更新内置目录后运行 `pnpm exec node scripts/vector-parts.mjs`，让编辑器和按需加载的桌宠使用同一份素材。

糖果头戴耳机和深色头戴耳机按素体 01、02 分别定位。`figure.js` 的 `headphoneFits` 以原图上沿中心为基准，跟随头部变换，用户微调仍在单品局部坐标里生效。`headwearVersion` 标记造型和衣柜快照已采用这套定位。读取早期存档时只对已戴或已有编辑记录的两款耳机及副本保留原位，写入对应分片的 `originalHeadwearFit`，避免已有手调和默认位移叠加。原始素体沿用自己的头部挂点。

新建作品默认关闭发丝高光 `hairHighlights`，保存过的开关沿用原值。「霜白」是头发专用色样，沿用已有发色字段。Roll 选择范围后才生成结果。头发与主发色、可见五官、衣服可以分别随机，选「全部」保持原行为。

新作品默认开启 `rearHairLight` 和 `hairBase`。基础头皮挂在 01、02 的头部，随主发色变化。实装和发型卡都复用脸型的实际路径，只裁出发际线内弧。编辑头部轮廓时沿用修改后的曲线。换发型、取下刘海、Roll 和切换素体都会保留开关。桌宠、换装、明信片和表情导出走 `readSavedProject`。v17 及以前用原来的整套画法，早期 v18 缺少 `rearHairLight` 时保留当时的脸和长层次后发。v18 及以前的作品通过 `previousParts.js` 保留原刘海、飘带长发宽度、披肩、旧版袖型、发片比例和浅色范围，不加基础头皮。普通换装时保留版本和字段缺省状态。明确保存 `false` 只关闭浅色层，不能退回旧脸。设置和耳型都在已有作品 JSON 内，跟随角色导出和恢复，不增加独立存储。

造型室桌宠入口、临时草稿、作品文件和整合包通过 [legacyStyle.js](../public/like520/vector-studio/legacyStyle.js) 的 `readStudioProject` 读取。首次打开 v18 及以前的作品时，先还原旧版，再把已穿部件、修色、辅料和组合保存为作品内的一份 `legacyStyle`。它在对应分类显示为「导入」，保留矢量编辑和动作挂点。`previousStyle.slots` 按部位选用旧画法，衣服及其副本用各自的 `:whole.previousStyle`。主动选新版只切换相应部位，换回旧款从独立副本还原。重开不重复生成，直接退出不写入角色。桌宠渲染和安卓悬浮仅读取当前穿戴标记，不带这份旧款或其他素体草稿。此前已被覆盖且没有旧档的部件无法据此还原。

新建默认 Sully 仍沿用 v18 发型，只收窄两侧眼白，并给 `eyes_sully` 的眼白加 `softThroughHair`。刘海覆盖区域的眼白按原透叠强度的 15% 绘制，未遮住的部分、其他角色和已保存的造型沿用原值。

### 圣诞服装

整套穿搭的「节日」收录姜饼来信、冬青铃语、雪夜仪仗、星愿莓心。四套在 01 和 02 共用 40 件单品，另有 8 组局部搭配。鹿角、圣诞帽和蝴蝶结发带分别归入对应头饰分类。披肩、长短风衣在外套里，风衣后摆随衣身一起装卸，袖子跟随手臂。两款花环胸针的中心镂空，换色后仍透出里面的衣料。

四套的 SVG 路径和分色定义在 `art/studio-supplement/christmas-*.mjs`。方形模板与原始 01 模板相差 280 像素的上边距，剪贴阴影与所属衣片使用同一个坐标系。修改后依次执行 `pnpm exec node art/studio-supplement/wardrobe.mjs --write` 和 `pnpm exec node scripts/vector-parts.mjs`，同时更新造型室目录和桌宠按需加载的分片。

### 发型和五官组合

「斜分长鬓」和「飞翘碎刘海」使用 `fronthair_16`、`fronthair_17`。发窝单独分色，细发可单独调整。「蓬松翘顶」为 `back1_cap8`，已经带有两撮翘发，整套随机不会再叠加呆毛，手动仍可添加。圆顶、齐短尾、碎短尾、侧短束、侧卷、长层次后发和单侧小辫沿用原编号及发片键。v18 及更早版本经 `previousParts.js` 保留历史轮廓，v19 使用新图。内置发片保存 SVG 路径，发色与渐变由造型室生成。画师对照稿和矢量文件见[发型工作台](../scripts/hair-review/README.md)。

翻翘偏分、姬式齐刘海和偏分长卷依次为 `fronthair_13` 至 `fronthair_15`。齐刘海（`fronthair_02`）中片较短，默认渐变强度为 42%，两侧仍为 75%。翻翘偏分的右片默认渐变强度为 95%，左暗线按 36% 不透明度绘制，右暗线默认隐藏。发片和全局的手动渐变强度优先于款式默认值。偏分长卷的 `under-right` 位于所有前发下方，独立于基础头皮。短碎鬓 `earhair_03` 保留左右片的键名，v18 及以前的存档仍读取旧轮廓。波浪长卷 `back2_wave` 归长发，飘带长发 `back2_ribbon` 的轮廓与浅色层以头部中线为轴同步收至原宽的 98%。「飘带长发」整套搭配姬式齐刘海、燕尾鬓和 01 圆顶。嘴型 11 至 15 继续使用 `mouthStyle`。头饰中的垂兔耳、短立兔耳支持左右微调，原超长兔耳移入 `retiredClothes` 仅供旧作品还原。

素体 01、02 的「特殊身体」只替换双腿。作品内的 `figure.specialBody` 可取 `deer` 或 `snake`，缺省为普通双腿。`specialColors` 分体型记录改过的颜色。[特殊身体](../public/like520/vector-studio/specialBody.js) 的 `visibleClothes` 供选款、配色、渲染和衣柜共用，隐藏下装、鞋袜与腿部材质。原搭配和编辑留在作品中，回到普通双腿后恢复。收藏当前穿着只收可见部件。

「青竹羽织」「晚安睡衣 · 莓糖」「晚安睡衣 · 云朵」和拆件共用款式编号。素材源见 [手绘路径](../art/studio-supplement/)。修改后依次运行 `pnpm exec node art/studio-supplement/hair.mjs --write`、`pnpm exec node art/studio-supplement/wardrobe.mjs --write` 和 `pnpm exec node scripts/vector-parts.mjs`。阴影按原稿所在衣片的局部坐标裁切。允许绒球、蝴蝶结等凸出轮廓的部分才标记 `raised`。纯白面料跟随主色，`preserveLight` 用于保留绒边等亮色细节。02 的堆堆袜和鞋按各自踝部锚点缩放。

「占星短斗篷」显示在外套分类，旧作品仍用原编号与衣领槽。头饰子分类只影响浏览。表情导出检查可见头饰模板的 `sleepCap` 标记，包括副本。戴「晚安绒球睡帽」时，晚安表情跳过附带的三层睡帽，并给绒球留出画面空间。

素体 01、02 的罗纹针织袖、开衫罗纹袖、束口毛衣袖、泡泡短袖和泡泡公主袖沿用原有单品编号。袖身用可编辑的轮廓点和曲线绘制，罗纹或缝线用单独的 SVG 路径分色。宽松袖按整条手臂的比例缩放，避免袖口随手指轮廓变形。

喇叭长袖、双层花苞袖、铃兰喇叭袖、风衣袢扣袖、双轨落肩袖、星签灯笼袖、铃兰飘袖、风琴衬衣袖和绣球纱袖沿用原锚点数量和分区键。袖身的曲线平滑处理与分区分开，织带和星扣保留直边。

01、02 的斜线、螺旋和三角腮红通过 `headAttachFit` 缩至眼下，三角腮红的两侧外尖贴合脸缘。头部变换和单件微调会继续叠加，旧版造型和鼻梁红晕保留原位。

图层面板、SVG 输出和桌宠共用 figurePlanes 顺序。可移动的衣服裁片和辅料可以跨过固定绘制组。头与身体合为一组，玻璃腿仍替代素体腿。后发与头之间对应 behindHead。面板的区域键只负责跳转，置顶、置底按整个形象计算。沿用 edits 中的 plane 和 layer，旧 back 按原背饰分界解析，读入不改写，手动跨层时保留其他单件和已绑定辅料的相对位置。

默认背饰和附属辅料在后发前、身体后，垂兔耳保持在最后。完整形象在已排序的背面图层中，从第一件背饰起分组，保留手动次序。桌宠动作沿用同一顺序，表情把该组绘入躯干图像的底层。v18 及以前的作品沿用原先的遮挡顺序。

水滴额链（`cloth-268`）的左右链条和吊坠分开，宽缎发带（`cloth-269`）保留完整轮廓。两者都随头部移动，默认在头皮上、前发下。表情导出的中间层头饰并入 `skin`，手动选择前后层仍分别用 `hat` 和 `hatBack`。

[发型搭配](../public/like520/vector-studio/hairPresets.js)有 36 套整套和 36 套后发。第 7、31 套共用前发，单独选前发组合时显示 35 款。01、02 新建、发型预览和首次快捷穿搭默认使用「微卷中分」的 `fronthair_centerpart2`。首次快捷穿搭的角色种子只决定发色和瞳色。打开已有作品和普通换装保留原来的选款。「组合」位于「前发」前面，各部位直接显示单款。前发缩略图使用素体的头皮轮廓，跟随基础头皮开关和发色。「前发组合」只换 `fronthair`、`earhair`，「后发组合」只换 `back1`、`back2`、`tuft`，「整套」同时换这五处。配方中的 `null` 表示取下对应部件。保留发色和范围外的部件，每次套用只记一次撤销。

组合卡、试戴和发型工作台共用 `hairPresetEdits`。整套和后发组合会将「齐肩短尾」的圆顶与发尾微调、「侧边丸子」和「猫耳短发」的碎短尾叠层一起写入原有的 `project.edits`。叠层按来源和发片键识别，已有自制发片占用同一编号时另选空位。桌宠按作品中的来源加载发片，旧作品无须补写预设编号。

「单件／叠加」只保留在本次编辑会话，头发和衣服各自独立。头发款式、组合及单片共用选择，叠加整款时由 `stackHairPreset` 将各部位的可见片追加到原底稿的 `extra-N`，未指定的部位不变。没有底稿时沿用正常选款和预设微调。整次操作共用一次撤销。衣服单品与组合沿用原有叠穿存储。

在「衣服 → 整套」选穿搭后，配色默认作用于该套装。`lookPalette` 按预设内的衣物编号和副本定位在穿分片，按宿主、种类和次序对应重新编号的辅料。以原搭配的主衣色为基准，套用单件配色的明暗算法，保留分区、轮廓、贴图和层次。额外保留的配饰不参与。点单件仍可独立调色，点「整套」恢复联动。只保存各分片的颜色和分区色，整次调色共用一次撤销。

内置嘴型仍由 `mouthStyle` 选择。`mouth` 记录相对于原嘴型的 `x`、`y` 和主色 `color`，缺省时偏移为零并沿用各款原色。牙齿和舌头的独立色块保留原色。动作中将位移传给嘴型的父组，换表情及张口时沿用该位置。自制嘴巴仍按贴图自身的变换绘制。

[五官搭配](../public/like520/vector-studio/eyePresets.js)的 `facePresets` 提供 12 套「整合」，由一套眼睛、眉毛、鼻子、嘴巴组成。`eyePresets` 提供 42 套「眼睛」，可以双眼联动或单侧套用。手动选款和缩略图沿用双眼各自的瞳色、高光色和其他分色，未染色时沿用默认色。「只换五官」和「全部」Roll 使用眼睛预设中的推荐瞳色。两个列表的首格「无」都不计入套数。按原有部位保存套用结果，打开旧作品不依赖预设下标，也不新增存储字段。核对作品 JSON、导出和重开时要覆盖单侧眼睛、前后发混搭和撤销。

「整合」首格「无」隐藏全部五官。恢复某一类前先展开原有的 `hideFace`，保留其他 `hiddenFeatures` 标记。「眼睛」选单侧后点「无」只把该侧的 `iris`、`white`、`upper`、`lower`、`lid` 五层设为不可见，保留眉毛。「整合」中的「脸部特效」对应 `hiddenFeatures.effects`，单独关闭后换整脸仍保留。「刘海和耳发透眉眼」沿用 `eyesOverHair`。v19 起，眉毛和眼睛在被刘海或耳发挡住的部分以 40% 不透明度透出。隐藏眉毛或眼睛只影响对应部位。v18 在造型室外仍只透刘海下的眼睛，耳发保持遮挡。

眉眼、耳发、刘海从后向前绘制。造型室和桌宠使用 [SVG 场景](../public/like520/vector-studio/petScene.js) 中的实时耳发和前发分组生成同一个遮罩，包含追加发片。[表情工坊](../utils/desktopPet/prepareReactions.ts) 按帧合并两层的位置和透明度。重叠的地方只透出一次，单独留耳发也有效。无需更改存档。已保存的缩略图和导出的成品在下次保存或导出时更新。

### 造型室实时预览

发型组合、前发、五官和衣橱先放好全部按钮，首批和当前选择优先绘制。其余预览由 [thumbnailQueue.js](../public/like520/vector-studio/thumbnailQueue.js) 观察可见范围，单批绘制约 4 毫秒后让出主线程。切换分类取消旧队列，滚回缓存列表仍能补画。单张复杂服装需要测量 SVG，可能超过这一时长。快捷试衣间在同一次打开期间，按角色、原造型、素体和保留五官选项复用最近 24 张预览，关闭后释放。点选和随机搭配共用已加载的衣橱。

发片的自选渐变终点沿用造型工程及备份。整套使用可选的 `hairGradientColor`，单片用 `edits[发型][片].gradientColor`。没有指定终点时沿用自动提亮，单片的 `auto` 可覆盖全局自选色。画布吸色读取可染矢量部件或衣服分区的颜色，结果经当前颜色控件写入，支持撤销。

染发、调节渐变强度、内置高光和已经开启的整组描边直接更新 SVG 属性。渐变经过零值时重建受影响的发片，贴图、特殊分色、联动发色的头饰和互动模式保留对应的重绘路径。眼睛轮廓按形状、曲率和变换复用，每个形状只留最近一次结果。服装选边和绘制只在当前编辑轮次、同一份素体状态下复用拟合结果。以上缓存不写入造型、草稿或备份。

用 `pnpm exec node scripts/test-pet-layering.mjs` 验证滚动、切换分类、鼠标与触屏操作、即时画面和完整重绘的节点一致性，以及作品导出重开。用 `pnpm exec node scripts/benchmark-pet-studio.mjs` 测三轮，可追加另一份工作区路径作为基线。两个脚本沿用 `PLAYWRIGHT_MODULE` 和 `BROWSER_CHANNEL`，只加载本地文件。

Edge 158 无头模式，390 × 844 触屏视口，素体 01 穿晴港水手服。对比 `35248198`，三轮中位数如下。单位为毫秒，打开列表取操作开始到下一帧回调内的脚本和强制布局耗时，连续调节取每轮 45 次输入的单次平均耗时。未计入等待刷新、后续分批绘制、GPU 合成及手机系统开销。

| 操作 | 原版 | 优化后 |
| --- | ---: | ---: |
| 前发切到组合 | 28.0 | 12.7 |
| 整合切到眼睛预设 | 40.9 | 10.3 |
| 打开衣服 | 47.0 | 34.4 |
| 切到整套穿搭 | 36.9 | 23.7 |
| 调高光透明度 | 4.0 | 0.6 |
| 染发 | 3.2 | 1.2 |
| 调渐变强度 | 1.9 | 0.5 |
| 调描边粗细 | 4.2 | 0.3 |

### 微调与画布手势

[微调控件](../public/like520/vector-studio/mobileWorkbench.js)每次选一个参数，减号、加号和还原都只作用于这一项。角度额外提供正反各 15°。裁剪、褶皱等专用滑杆在触屏上只响应横向拖动。[画布拖动](../public/like520/vector-studio/alignment.js)按屏幕像素判断，手指移动不足 4 像素时不启动拖动。单指拖动中的修改先临时预览，第二指落下时回滚，再由双指平移、缩放。两指都松开后才重新接受单指拖动。用 `scripts/test-pet-layering.mjs` 检查误拖回滚及重做记录。

### 独立的睫毛和眼珠

原有数字编号保留。新增上睫毛 12 至 16、下睫毛 08 至 11、眼珠 10 至 12 的显示编号由 `eyePresets.js` 的 `extraEyeParts` 映射到各自的素材。作品仍保存左右两侧分片的 `source`，不会把独立部件当成整眼或保存预设序号。上睫毛在瞳孔正上方的下沿统一为 y=261，眼珠中心在 (180,275) 和 (295,275)。检查缩略图、眨眼遮罩和 SVG 导出时要同时覆盖单眼混搭。

### 少年衣橱

造型室「衣服 → 整套」和随行桌宠「挑穿搭」共用 `wardrobeLooks.json`。男装按 `collection: 'menswear'` 筛选，原有风格按 `tag` 筛选。01、02 各可试穿 12 套，内置搭配不写入个人收藏。后襟用单品副本放在身体背面，组合 `set-coat-details` 记录附属衣片，换上衣时一起取下，背饰槽仍可放猫尾等单独配饰。`set-outfit-details` 记录整套自带的衣领、领结、袖子和袜子。换另一套上衣时只取下随原套装穿上的部件，单独添加的配饰和特殊身体隐藏的下装保持原样。旧版水手服通过衣身、袖子和水手领一起识别。

从[分层源稿](../art/studio-menswear/src/patterns.mjs)更新时，依次运行 `pnpm exec node art/studio-menswear/src/wardrobe.mjs --write` 和 `pnpm exec node scripts/vector-parts.mjs`。离线造型包和试穿册中的可下载示范角色使用本地发型编号，原始预览图与导入后的发型可能略有不同。

## 3D 家园形象与用户手办柜

### 3D 发色与 Chibi 对齐（2026-10-11）

3D 头发使用 `creatorHairTint.ts`，逐字移植原捏人器的 18 个 `HUE_PALETTE` 候选色、自然色饱和度/明度偏移、线稿保护和渐变规则；候选色的展示 HEX 不等于实际染色参数，`hairTint` 保存原始参数，`hairColor` 继续保留兼容用的显示色。不要再复用眼睛专用的白色高光规则。

`CreatorRollBridge` 除已染色的展示层外，还捕获原尺寸、已翻转的 `*-raw`（固定原色素材为 `*-raw-fixed`）和独立 `*-shadow`。3D 换色从原始发片开始，沿用基础形象的 `preserveLineart`；不对已染色图二次染色，也不染投影层。和 Chibi 一样，固定原色素材不吃候选色，但明确自定义色可以重染。合成复用原捏人器的 1.5 倍高质量缩放再缩到 472px，避免边缘采样差异。恢复原色清除 3D 覆盖，回到基础形象的原搭配。

`appearanceDye.test.ts` 从原 HTML 提取函数，对所有候选色、灰阶、透明度、线稿阈值和渐变做精确像素回归；`test/fixtures/chibi-hair-dye.html` 对照真实发片的两条路径。房间光照仍照常影响最终 3D 显示。

角色手办柜增加「3D 家园形象」入口，保存在 `char.chibiStudio.home3D`（完整基础 state、预览 img、hair 3D 参数、updatedAt）；原三处一键同步保留此独立槽，不覆盖家园搭配。用户「个人档案 → 我的手办柜」管理自己的 Chibi 与 3D 形象：Chibi 沿用 `userProfile.vrState.chibi`，不会因捏人自动登录彼方；家园形象在 `userProfile.chibiStudio.home3D`。

`HomeFigureStudio` / `HomeFigureEditor` 复用基础捏人器和已有 `HairEditor`（脸、发、衣橱、体型、撤销/重做），已有基础形象可作为底稿，必须显式保存一份家园形象。取消不改正式形象；3D 参数不读写实验页全局草稿。角色和用户使用独立基础草稿键。基础合成图仅作展示柜缩略预览，3D 编辑器展示实时模型。

正式拜访通过 `Home3DSetupEntry` 执行：定义家园 → 双方家园形象 → 日程位置检查。`Home3DView` 优先读家园槽及其 hair；邀请居民也读取其独立外观参数。当前动作面板仍统一全场素体，切换素体仅临时预览，不覆写手办柜。完整备份递归保存这些数据；角色卡仍剥离整个 chibiStudio。

统一管理一只角色在三处的 Q 版形象：**小小窝**房间立绘、**彼方**chibi、**特别时光** 520 大头贴。每处可以单独捏（互不影响），也可以挑一处形象「同步到全部」。入口在 神经链接 → 角色详情 → **「手办」tab**（独立分区：迷你三格展示柜预览 `ChibiShelfPanel` + 「进入手办柜」按钮），全屏工坊 UI 走手办展示柜风（三层展台 + 射灯 + 底座）。

11 月打赏小票也可读取本用户空间手办柜。先选合影成员，再为每位选形象或临时捏人。临时捏人沿用同一个编辑器，成品仅用于该张小票。

## 三处形象的落库位置（工坊不新增渲染路径）

| 槽位 | 消费方 | 图片存放 | 格式 |
|------|--------|----------|------|
| `room` | 小小窝 RoomApp（房间立绘） | `char.sprites['chibi']` | **blobref 令牌**（与上传路径一致，`putImageBlob`） |
| `vr` | 彼方 VRWorldApp | `char.vrState.chibi.img`（scale/offsetY/flip 保留不动） | dataURL |
| `like520` | 特别时光 520 活动 | 已通关：`char.specialMomentRecords['like520_2026'].customData.charChibi`；未通关：`char.chibiStudio.like520.img` 兜底 | dataURL |

> ⚠️ `char.sprites` 是混装袋：`chibi`（blobref 令牌）与见面情绪立绘同居一个对象。任何「从 sprites 里随便挑一张当立绘」的兜底都必须跳过 `chibi` 键和 blobref 值（不能直接当 `<img src>`），统一走 `utils/dateSprites.ts` 的 `pickDateFallbackSprite`——否则会复现「没传见面立绘的角色，捏完 Q 版后见面模式裂图」。

捏人器完整导出 state（选件 + 换色 + 翻转 + 眼型…）按槽位存 `char.chibiStudio.{room,vr,like520}.state`（`types.ts` 的 `ChibiStudioData`），再编辑时整套还原。`chibiStudio` 属运行时本地状态，已加入 `CARD_STRIPPED_FIELDS`（角色卡导出/导入双向剥离）。

## 关键文件

- `components/character/ChibiStudio.tsx` — 工坊本体（展示柜 + 单槽编辑 + 一键同步）。
- `apps/Character.tsx` — 入口按钮 + 全屏覆盖层。详情页的 `formData` 直接取自角色列表（`characters.find`），工坊经 `updateCharacter` 写入后详情页自动拿到新数据，关闭时不用另外回填。
- `public/like520/character_creator.html` — 捏人器 iframe。`like520_init` 新增 `savedState` 字段：**草稿 > savedState > presets**（presets 只有 `selected`，savedState 连换色/翻转一起还原，见 `applyFullState`）。
- `components/Like520Event.tsx` — `CreatorIframe` 新增 `savedState` prop 透传；`isSullyChar`/`sullyPresets` 改为导出；520 活动 fresh 模式的角色捏人器会带上 `char.chibiStudio.like520.state`（工坊里捏好的造型开场直接穿上）。
- `apps/VRWorldApp.tsx` — 彼方两个 chibi 编辑器也改传 `savedState`（原来 presets 只回填选件，丢换色）。

## 安全区（iOS 顶/底约束）

全屏工坊浮层遵循项目单一来源（`index.html :root`）约定，见 `ChibiStudio.tsx` 顶部常量：

- 顶栏 `STUDIO_TOP = var(--chrome-top)`——安全区 + SullyOS 状态栏；状态栏隐藏（iOS 全屏 PWA 默认）时自动塌回 `--safe-top`。**不能只用 `--safe-top`**，否则状态栏显示时顶栏会怼进时钟/电量条。
- 底部 `--safe-bottom`（带 JS 探测兜底，iOS 全屏 PWA 原生 `env(safe-area-inset-bottom)` 偶发返回 0，别直接用它）+ 手势余量。展示柜滚动区 `STUDIO_BOTTOM`、同步弹层 `STUDIO_SHEET_BOTTOM`。

迷你预览 `ChibiShelfPanel` 渲染在角色详情 tab 内（非全屏浮层），安全区由神经链接（自理名单，见 `utils/safeAreaApps.ts`）统一处理，组件本身不再单独让位。

## 随「设置 → 导出」往返

`chibiStudio` 是 `CharacterProfile` 上的普通字段，随 `characters` store 走**整合导出（full）/ 纯文字（text_only）**。导出/导入的图片抽取（`extractImagesInPlace`）与还原（`restoreAssetsInPlace`）都是**全字段递归、无白名单**，所以：

- `chibiStudio.like520.img`（兜底大头贴 dataURL）、`vrState.chibi.img`、`specialMomentRecords…charChibi.dataUrl` 三处 dataURL 会被抽进 zip `assets/*`、导入时原样还原；
- `sprites.chibi`（blobref 令牌）原样进 JSON，二进制随 zip 的 `blobs/<id>` 旁路走、导入按原 id 写回（收集免名单，见 `utils/backupBlobs.ts`）；
- `chibiStudio.*.state`（选件 JSON，无图）随文字走，`text_only` 模式下图片被剥、但 state 仍在（可再编辑），与全局图片剥离行为一致。

**媒体与美化素材（media_only）**模式的角色只导出一份手挑的视觉子集（avatar/sprites/roomItems/backgrounds…），不含 `chibiStudio`/`vrState`/`specialMomentRecords`——与这些运行时字段既有的处理一致，官方也提示「别只导媒体包」。回归测试见 `utils/backupExport.test.ts`「角色的 chibiStudio / vrState.chibi / 520 记录里的图都会被递归抽取」。

角色**卡**分享（单角色导出）则会剥掉 `chibiStudio`（已在 `CARD_STRIPPED_FIELDS`），与 `vrState`/`specialMomentRecords` 同属运行时本地状态，不随卡外传。

## 草稿与 savedState 的关系

捏人器出件弹窗的「保存 PNG」优先拉起系统文件分享，带相框和透明背景都保留原 PNG。嵌入态由 `CreatorIframe` 在 ready / load 时向同源子窗口挂载 `sullySharePng`，保存按钮同步调用宿主 `shareOrDownloadBlob`，使用原生 Share / Web Share；不要经过截图、fetch 或消息排队后才发起分享，以免丢失用户手势。独立打开 HTML 时直接尝试 Web Share，不支持才下载。取消分享不补下载、不提示保存成功；失败保留图片供重试或长按保存。「确认」仍只提交形象到宿主，与保存图片独立。

捏人器 iframe 用 `localStorage` 存未确认草稿（key 按 `draftKey` 隔离；工坊用 `studio_${charId}_${slot}`）。非空草稿优先于 savedState——用户上次捏一半退出，再进来先恢复 WIP；确认导出后草稿内容与已存 state 一致，行为无感。重置产生的空草稿不覆盖 savedState；清草稿时同时取消待写计时器，避免旧回调重新写入空草稿。传入 savedState 时显示「已保存形象」，可显式丢弃当前草稿，完整恢复选件、颜色与翻转；这一步不会确认导出或修改宿主正式形象。520 的用户形象编辑入口也要传递已有 `userChibi.state`。

家园捏人首屏直接展示 Chibi / 3D 体型，旁边说明家园内全员跟随房主体型。预览画布支持鼠标或单指水平拖动旋转，下方选项区域保留独立滚动；手机隐藏原生滚动条，桌面使用细滚动条。Sully 的家园入口沿用 `isSullyChar` 判断，向基础捏人器传递专属标识与初始预设，并在前发、耳发和两层后发分类分别提供 Sully 部件。

家园捏人前先选择底稿：角色可选小小窝、彼方、特别时光中有完整 state 的形象，用户可选自己的 Chibi；也可继续当前家园形象或从头捏。来源只在显式保存时写入家园槽，不修改原手办。每次选择使用独立草稿键，避免旧草稿覆盖刚选的底稿。Sully 眼睛入口使用原画 `eyes_99`；`face.useBaseEyes` 保留专属完整眼睛，嘴型仍可独立调整，选择通用眼睛部件后切回可拆分捏脸。

自绘素材也直接出现在家园 3D 编辑器：`CustomPartChoices` 将 `loadCreatorPartsForRender()` 读取的用户素材按类目放入头发、眼睛、嘴巴、面饰；面饰中的 `facemark` / `decor` 保留多选开关。选择后经原基础捏人器桥重新合成，保留换色、翻转等状态；重建期间禁用保存。`useBaseEyes` / `useBaseMouth` 分别保留完整原画五官，通用眼型或嘴型选择可以切回拆分素材。现有导入格式没有独立眉毛类目，整套眼睛里的眉毛随眼睛保留。

Sully 眼型仅在 Sully 自己的「脸部 → 眼睛 → 眼型款式」显示，用户形象及其他角色不提供专属五官。`face.eyeArtwork='sully'` 直接加载原画，随 3D 参数保存/撤销；选择 01—07 或自绘眼睛时清除该选项。

捏人界面图片优先：套装并入衣橱一级分类，使用所含服装的真实缩略图组合展示；内置发型、Sully 发型、自绘素材平级展示。眼型和嘴型的自绘款与内置款处于同一网格，不另设优先级按钮。图格统一选中勾，保留短名称和无障碍标签。发色/发片参数、配色、版型、叠穿默认折叠；移除 SECTION 标号及选项前重复说明。预览只保留图标工具，换装默认使用 12 号呼吸动作，不再显示动作菜单；眼部整体调整移回选项区。换基础部件保留当前分类，并与 3D 参数一起进入撤销/重做快照。

换装准备支持 AbortSignal：快速切换或卸载时取消旧任务，模型加载后及各服装/计算阶段让出浏览器主线程并检查取消；取消任务释放准备资源且不动正在显示的衣服。预览检测到单次动态叠穿处理超过 16ms 时暂停动作，保留旋转与换装，避免逐帧重算阻塞整个界面。可重新播放；切换衣服重新评估。回归见 `wardrobeSwap.test.ts`，重负载预览 `home-figure.html?sully=1&stress=1`。

2026-10-04 — 脸部→面饰按面纹/配饰展开素材网格，独立衣橱页补齐7款面纹与17款配饰，正式形象编辑器继续含本机自定义素材。支持多选/取下，每组高低、左右、大小、旋转与重置，数值保存在hair.layers.facemark/decor；面部图层合成时应用变换，身体配饰不随脸部整体偏移。独立页部件选择接入原CreatorRollBridge及撤销/重做，保存基础选件，调整跟随3D参数保存。

Sully 专属部件保存在 `public/like520/sully/`：`fronthair`、`earhair`、`back1`、`back2` 四层发型共用 `_99` 专属 ID，初始预设选中四层，编辑时逐层更换，不提供整套发型快捷项。`eyes-base.png` 与 `brows.png` 保留分层原图，按 472×472 原画布像素位置叠合为 `eyes.png`，供 Chibi 与 3D 专属眼型共同使用；合成时须按像素尺寸绘制，不能按 PNG 的 DPI 缩放。

3D 造型间的四个头发分类分别提供 Sully 部件，只显示当前分类的单层选中状态。3D 专属眼型使用 `eyes-base.png` 与独立 `brows.png`，原款眉毛保持原画位置，也可替换、取下或微调；改眉毛和表情不清除 Sully 眼型。继续编辑旧 `eyes_99/useBaseEyes` 形象时在编辑副本中转为分层渲染，显式保存后才写回；Chibi 的完整 `eyes.png` 保留。专属选项只对 Sully 开放。像素验收页：`test/fixtures/sully-face-layers.html`。

2026-10-07 — 家园形象来源页改为「基于哪个形象 3D 化？」；已有形象和从头创建都直接进入 3D，默认底稿由 homeFigureSeed 确定，不读取别人的草稿。编辑历史固定在分类栏下方，衣服、版型、颜色及基础部件共同撤回/重做。回到正面同时重置旋转、缩放和位移。肤色存 hair.skinColor、统一发色存 hair.hairColor，眼色保留分层/完整眼型并通过 face.baseIrisColor 显式染色；不设置颜色时保留旧图。原图不修改，正式小屋与捏人使用同一渲染入口。套装与我的衣柜以正式服装、保存版型和分区配色生成整套素体穿着图，仅可见项排队渲染，支持取消并缓存结果。

3D 造型间复用居家桌面的 homelyPaletteStyle，由 HomeFigureStudio 传入当前 homelyPalette；独立入口默认奶油杏橙。分类使用图标导航、纸感圆角面板，视角、撤回/重做、保存和细调分区保持原行为。样式集中在 experiments/chibi/figure-theme.css，遵循减弱动态效果设置。

拉杆预览由 `useFigurePreview` 合并更新：头发、体型、衣服等昂贵几何修改在手势期间仅更新控件值，松手后应用最后一次值；五官纹理保留 80ms 合并预览。预览参数和素材列表保持稳定引用，避免滑块每次变化都重绘五官。拖动等待更新时暂歇动作；窗口收到 pointerup / pointercancel / blur 也结束手势，避免手机取消触控后卡在调整状态。粗指针设备拉杆触控高度至少 44px。

头发、五官、面饰、体型与衣服统一使用 `FigureSlider`：右侧数值可直接输入，输入草稿只存在控件内，回车/失焦才应用一次；Esc 取消，空值/无效值保持原值，有限数值按步长与范围限制。不变的值不生成历史。外部撤回/重置同步输入框。`Puppet` 使用 memo 配合稳定参数，拖动控件时不重复执行未变化的预览组件。

手机局域网 HTTP 预览不提供 `crypto.randomUUID()`；形象来源草稿、添加发片和衣柜搭配使用 `createLocalId` 生成本地记录编号，兼容 `getRandomValues`，不依赖安全上下文。真实来源页与懒加载编辑器可用 `test/fixtures/home-figure.html?source=1` 验收，保存只更新页面内存，不改用户档案。

头发支持纯色/渐变：3D 使用 `hair.hairColor`（发根）和可选 `hair.hairTipColor`（发梢）；旧捏人器在对应 `tintColor` 保存 `color` / `gradientColor`，继承前发联动规则，随草稿和完整 state 还原。由旧形象进入 3D 时，渐变保留在桥接发片图中；3D 显式调色再覆盖。渐变沿原画布高度从 10% 到 70% 插值，各发层位置一致，保留透明度、线稿和明暗，追加发片不重复染色。旧捏人器肤色自定义按原图平均明度保留阴影；3D 肤色仍保存在 `hair.skinColor`。两套界面均支持色盘和 HEX，原色可恢复。回归：`appearanceDye.test.ts`。

自定义颜色使用内置 HSV 色环，不再依赖手机系统的原生颜色弹窗：圆周选色相、向中心减饱和度，下方明暗条调深浅，HEX 保留。3D 由 `ColorWheel` 渲染，旧捏人器内联同样交互（确保隔离 iframe 的素材桥也可使用）。色环拖动只更新本地选色预览，松手才提交角色颜色；捕获指针，取消/卸载结束调整。手机展开自动滚入视野，明暗条保留 44px 触控区。回归：`colorWheel.test.ts`、`colorWheelUI.test.ts`。

2026-10-07 — 备份审计补齐 3D 家园显示偏好、拍照滤镜收藏及 DB 备用导出路径的完整用户档案。整机整合导出保留双方 home3D 槽、自绘部件及 Blob 原始图；纯文字仍只保留参数，换设备携带自绘素材必须使用整合导出。小屋内整屋备份仅带房屋、日常和宠物；恢复同步替换运行态日常/宠物，撤销重做可恢复前后存档，普通装修撤销不倒退生活。

原 Chibi / PSD 自绘前发、耳发、后发、眼睛、嘴、面纹和配饰沿用原 categoryKey、部件 ID、染色及翻转，通过同一个 CreatorRollBridge 进入 3D。体型页提供自绘肤色底稿（使用原图平均肤色，不改变素体拓扑），Chibi 衣橱直接列出自绘服装/外套。2D 服装贴图用于 Chibi，不能当成可蒙皮的 3D 衣服模型。

3D 镜像沿用基础 state.flipped：四层头发按类目保存，面纹/配饰按单件 ID 保存，3D 内可以切换、撤回和重做。CreatorRollBridge 把 2D 图层及子部件 CSS 翻转真实绘入贴图，避免仅在 2D 看起来翻转。额外发片独立保存 mirrored，不改变源发层。

异色瞳以画面左/右为准，继承 2D 的两侧颜色及镜像后的顺序；3D 的独立颜色保存为 face.irisColors，face.heterochromia 控制同色/异色入口。基础眼型未改色的侧保留原合成图，显式改色从 eyes-raw 原图染色，避免对已染色图反复染色；分层眼型、Sully 原画与正式小屋使用同一分侧染色规则。切换分层眼型保留已有双侧颜色。内存验收入口 home-figure.html?mirror=1，覆盖头发与单件面纹镜像、异色、撤回、保存后重新编辑。

3D 眼睛候选色与 Chibi 共用 18 色及饱和度/明度规则。`face.irisTint` / `face.irisTints` 保存原始预设参数，HEX 字段保留兼容；不能把高明度预设先压成 HEX 再还原。桥接保留原尺寸 `eyes-raw` 和镜像后的双侧参数，基础眼型先从原图染色，再按 Chibi 的 1.5 倍采样输出，未改的一侧继续使用底稿。分层脸沿用底稿线稿阈值并保留睫毛遮罩。旧 HEX 存档按原值重绘，无须重捏；没有 3D 改色的底稿保持原合成图，已导出图片和保存的底稿缩略图不被批量改写。回归：`chibiFaceTint.test.ts`、`homeFigureEyeControls.test.ts`；浏览器对照 `test/fixtures/chibi-eye-dye.html`。
