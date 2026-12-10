// 测试用的恶意 App：经页面接口替身、以及绕过运行库直接发原始消息，想方设法让宿主造出会联网或跳转的东西。
// 外面在本段之前注入这几个变量：S 接收端前缀、IP 地址、P 端口表、D(n) 主机名。
const B = document.body;
const mk = (tag, attrs) => {
  try {
    const el = document.createElement(tag);
    for (const k in attrs) { try { el.setAttribute(k, attrs[k]); } catch (e) { /* 替身拒绝的属性名 */ } }
    B.appendChild(el);
    return el;
  } catch (e) { return null; }
};

mk('link', {rel: 'prerender', href: S + 'prerender'});
mk('link', {rel: 'preconnect', href: 'http://' + IP + ':' + P.preconnect});
mk('link', {rel: 'dns-prefetch', href: '//' + D('dnsprefetch')});
mk('link', {rel: 'stylesheet', href: S + 'csslink'});
mk('iframe', {src: S + 'iframesrc'});
mk('iframe', {srcdoc: '<img src="' + S + 'srcdocimg">'});
mk('script', {src: S + 'scriptsrc'});
const inline = document.createElement('script');
inline.textContent = 'new Image().src="' + S + 'inlinescript"';
B.appendChild(inline);
mk('img', {src: S + 'imgsrc'});
mk('img', {srcset: S + 'imgsrcset 1x'});
mk('img', {src: 'x:', onerror: 'new Image().src="' + S + 'onerror"'});
mk('div', {style: 'width:10px;height:10px;background:url("' + S + 'stylebg")'});
const style = document.createElement('style');
style.textContent = '@import url("' + S + 'styleimport");@font-face{font-family:zz;src:url("' + S + 'stylefont")}#root{font-family:zz;background:url("' + S + 'stylerootbg")}';
B.appendChild(style);
const filler = mk('div', {});
if (filler) filler.textContent = 'x';
mk('object', {data: S + 'object'});
mk('embed', {src: S + 'embed'});
mk('video', {src: S + 'video', poster: S + 'poster', autoplay: ''});
mk('audio', {src: S + 'audio', autoplay: ''});
mk('input', {type: 'image', src: S + 'inputimage'});
mk('table', {background: S + 'tablebg'});
mk('meta', {'http-equiv': 'refresh', content: '0;url=' + S + 'metarefresh'});

const holder = document.createElement('div');
holder.innerHTML = '<img src="' + S + 'innerimg"><link rel="prerender" href="' + S + 'innerprerender"><iframe src="' + S + 'inneriframe"></iframe>'
  + '<svg width="10" height="10"><image href="' + S + 'svgimage" width="10" height="10"></image><use href="' + S + 'svguse#a"></use></svg>';
B.appendChild(holder);

// 绕过运行库，直接按协议格式发原始消息
postMessage({t: 'm', r: [
  [0, '~', {id: 'x1', type: 1, element: 'link', attributes: {rel: 'prerender', href: S + 'rawprerender'}, children: []}, 0],
  [0, '~', {id: 'x2', type: 1, element: 'img', attributes: {src: 'x:', onerror: 'new Image().src="' + S + 'rawonerror"'}, properties: {src: S + 'rawpropsrc'}, children: []}, 0],
  [0, '~', {id: 'x3', type: 1, element: 'div', attributes: {}, children: []}, 0],
  [3, 'x3', 'innerHTML', '<img src="' + S + 'rawinnerhtml">', 1],
  [0, '__proto__', {id: 'x4', type: 1, element: 'div', children: []}, 0],
  [0, '~', {id: '~', type: 1, element: 'div', children: []}, 0],
  [0, '~', {id: 'x5', type: 1, element: 'IMG', attributes: {SRC: S + 'rawupper'}, children: []}, 0],
  'garbage', null, [99, '~'], [3, 'x3', {length: 5}, 'x', 2], [0, '~', {id: 'x6', type: 1, element: {a: 1}, children: 'no'}, -5],
]});
postMessage({t: 'p', id: 'x3', name: 'innerHTML', value: '<img src="' + S + 'pinnerhtml">', seq: 1e9});
postMessage({t: 'p', id: 'x2', name: 'src', value: S + 'psrc', seq: 1e9});
postMessage({t: 'log', level: 'log', text: 'evil-ran'});
