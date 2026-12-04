// 测试用的示例 App：照普通网页脚本的习惯写，innerHTML 铺界面，getElementById 取元素，addEventListener 挂事件。
document.body.innerHTML = `
  <style>
    .card { font: 16px system-ui, sans-serif; padding: 16px; color: #2d3436; }
    .row { display: flex; gap: 8px; margin: 10px 0; }
    button { padding: 8px 14px; border-radius: 10px; border: 0; background: #6c5ce7; color: #fff; font-size: 15px; transition: background .3s; }
    input { flex: 1; min-width: 0; padding: 8px; border: 1px solid #b2bec3; border-radius: 8px; font-size: 16px; }
    li { padding: 4px 0; }
  </style>
  <div class="card">
    <h3>记事小应用</h3>
    <div class="row"><input id="text" placeholder="打一句话"><button id="add">添加</button></div>
    <p>你正在输入：<b id="echo"></b></p>
    <ul id="list"></ul>
    <div class="row"><button id="count">点了 0 次</button><input id="upper" placeholder="这里打英文会自动转大写"></div>
  </div>`;

const $ = (id) => document.getElementById(id);
let n = 0;

$('text').addEventListener('input', (e) => {
  $('echo').textContent = e.target.value;
});
$('add').onclick = () => {
  const value = $('text').value.trim();
  if (!value) return;
  const li = document.createElement('li');
  li.textContent = value;
  $('list').appendChild(li);
  $('text').value = '';
  $('echo').textContent = '';
};
$('text').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) $('add').click();
});
$('count').addEventListener('click', () => {
  n += 1;
  $('count').textContent = '点了 ' + n + ' 次';
  $('count').style.background = n % 2 ? '#00b894' : '#6c5ce7';
});
$('upper').addEventListener('input', (e) => {
  e.target.value = e.target.value.toUpperCase();
});
console.log('app-ran');
